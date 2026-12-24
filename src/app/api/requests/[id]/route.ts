import { NextRequest, NextResponse } from "next/server";
import { removeStoredFile } from "@/lib/attachments";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { query, queryClient, queryOne, withTransaction } from "@/lib/db";
import { getAssigneesForTeam, getProductionEmails, getActiveUserEmailsByRole } from "@/lib/assignees";
import { logApproval } from "@/lib/audit";
import { isApprovalRoutingError, resolveFirstApprovalStage } from "@/lib/approval-routing";
import { logNotification } from "@/lib/notifications";
import { COST_CURRENCIES, PRIORITIES, TEAM_NAMES, type TicketStatus, type TeamName, type UserRole } from "@/types/db";
import { isRequesterForActiveRole } from "@/lib/tickets";
import { doaEnabled } from "@/lib/doa/enabled";
import { canAccessTicket } from "@/lib/ticket-access";
import { getPrimaryRole, hasRole } from "@/types/db";

const STAGE_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  PENDING_L1_APPROVAL: "Pending L1 Approval",
  PENDING_FH_APPROVAL: "Pending Department Head Approval",
  PENDING_FINANCE_APPROVAL: "Pending Finance Approval",
  PENDING_CFO_APPROVAL: "Pending CFO Approval",
  PENDING_CDO_APPROVAL: "Pending CDO Approval",
  ASSIGNED_TO_PRODUCTION: "Assigned to Production",
  ORDER_PLACED: "Order Placed",
  DELIVERED_TO_REQUESTER: "Delivered to Requester",
  CONFIRMED_BY_REQUESTER: "Confirmed by Requester",
  CLOSED: "Closed",
  REJECTED: "Rejected",
};

const ROLE_POSITION_LABELS: Partial<Record<UserRole, string>> = {
  L1_APPROVER: "L1 Approver",
  FUNCTIONAL_HEAD: "Department Head",
  FINANCE_APPROVER: "Finance Approval",
  CFO: "Finance Team",
  CDO: "CDO Approval",
  PRODUCTION: "Procurement Team",
};

function actorName(sessionUser: { name?: string | null; email?: string | null }) {
  return sessionUser.name || sessionUser.email || "System";
}

function assigneeLabel(position: string, assignee?: { name: string | null; email: string } | null) {
  if (!assignee) return position;
  return `${position}: ${assignee.name || assignee.email}`;
}

const TICKET_SELECT = `id, request_id AS "requestId", title, description, requester_name AS "requesterName", department,
  component_description AS "componentDescription", item_name AS "itemName", brand_name_company AS "brandNameCompany",
  preferred_supplier AS "preferredSupplier", country_of_origin AS "countryOfOrigin", bom_id AS "bomId", product_id AS "productId",
  project_customer AS "projectCustomer", need_by_date AS "needByDate", charge_code AS "chargeCode",
  cost_currency AS "costCurrency", estimated_cost AS "estimatedCost", rate, unit, estimated_po_date AS "estimatedPoDate",
  place_of_delivery AS "placeOfDelivery", quantity, deal_name AS "dealName", team_name AS "teamName", priority, status,
  rejection_remarks AS "rejectionRemarks", requester_id AS "requesterId", delivered_at AS "deliveredAt",
  confirmed_at AS "confirmedAt", auto_closed_at AS "autoClosedAt", created_at AS "createdAt", updated_at AS "updatedAt"`;

const TICKET_JOIN_REQ = `SELECT t.id, t.request_id AS "requestId", t.title, t.description, t.requester_name AS "requesterName",
  t.department, t.component_description AS "componentDescription", t.item_name AS "itemName",
  t.brand_name_company AS "brandNameCompany", t.preferred_supplier AS "preferredSupplier",
  t.country_of_origin AS "countryOfOrigin", t.bom_id AS "bomId", t.product_id AS "productId",
  t.project_customer AS "projectCustomer", t.need_by_date AS "needByDate",
  t.charge_code AS "chargeCode", t.cost_currency AS "costCurrency", t.estimated_cost AS "estimatedCost", t.rate, t.unit,
  t.estimated_po_date AS "estimatedPoDate", t.place_of_delivery AS "placeOfDelivery", t.quantity, t.deal_name AS "dealName",
  t.team_name AS "teamName", t.priority, t.status, t.rejection_remarks AS "rejectionRemarks", t.requester_id AS "requesterId",
  t.delivered_at AS "deliveredAt", t.confirmed_at AS "confirmedAt", t.auto_closed_at AS "autoClosedAt",
  t.created_at AS "createdAt", t.updated_at AS "updatedAt",
  u.id AS "rId", u.email AS "rEmail", u.name AS "rName"
  FROM tickets t LEFT JOIN users u ON t.requester_id = u.id`;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const rows = await query<Record<string, unknown>>(
    `${TICKET_JOIN_REQ} WHERE t.id = $1`,
    [id]
  );
  const row = rows[0];
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const ticket = {
    ...row,
    requester: (row.rId != null) ? { id: row.rId, email: row.rEmail, name: row.rName } : null,
  } as Record<string, unknown>;
  delete ticket.rId;
  delete ticket.rEmail;
  delete ticket.rName;

  const activeRole = session.user.activeRole ?? getPrimaryRole(session.user.roles);
  const roles = activeRole ? [activeRole] : [];
  const userTeam = session.user.team ?? null;
  const isRequester = ticket.requesterId === session.user.id;
  if (
    !isRequester &&
    !(await canAccessTicket(roles, userTeam, ticket as { requesterId: string; status: TicketStatus; teamName: TeamName }, id, session.user.id))
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const lineRows = await query<Record<string, unknown>>(
    `SELECT id, sort_order AS "sortOrder", component_name AS "componentName", bom_id AS "bomId",
     cost_per_item AS "costPerItem", quantity, item_description AS "itemDescription",
     manufacturer, preferred_supplier AS "preferredSupplier", country_of_origin AS "countryOfOrigin",
     extra_spares AS "extraSpares", remarks, zoho_available AS "zohoAvailable"
     FROM ticket_line_items WHERE ticket_id = $1 ORDER BY sort_order ASC`,
    [id]
  );
  (ticket as Record<string, unknown>).lineItems = lineRows;

  return NextResponse.json(ticket);
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const ticket = await queryOne<{
    status: TicketStatus;
    requesterId: string;
    requesterEmail: string | null;
  }>(
    `SELECT t.status, t.requester_id AS "requesterId", u.email AS "requesterEmail"
     FROM tickets t LEFT JOIN users u ON t.requester_id = u.id WHERE t.id = $1`,
    [id]
  );
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (doaEnabled() && ticket.status !== "DRAFT") {
    return NextResponse.json({ error: "A submitted request cannot be deleted. Withdraw it instead." }, { status: 400 });
  }

  const activeRole = session.user.activeRole ?? getPrimaryRole(session.user.roles);
  const isSuperAdmin = hasRole(session.user.roles, "SUPER_ADMIN");
  const requesterEmail = ticket.requesterEmail?.trim().toLowerCase() ?? "";
  const sessionEmail = session.user.email.trim().toLowerCase();
  // the new screens go by who raised it, whichever profile they are working in
  const isRequester = (doaEnabled() && ticket.requesterId === session.user.id) ||
    isRequesterForActiveRole(activeRole, ticket.requesterId, session.user.id, requesterEmail, sessionEmail);
  if (!isSuperAdmin && ticket.status !== "DRAFT") {
    return NextResponse.json({ error: "Only draft tickets can be deleted" }, { status: 400 });
  }
  if (!isSuperAdmin && !isRequester) {
    return NextResponse.json({ error: "Only the requester can delete this draft" }, { status: 403 });
  }

  const attachments = await query<{ filePath: string }>(
    `SELECT file_path AS "filePath" FROM ticket_attachments WHERE ticket_id = $1`,
    [id]
  );

  await query("DELETE FROM tickets WHERE id = $1", [id]);

  await Promise.all(
    attachments.map((attachment) =>
      removeStoredFile(attachment.filePath).catch((error) => {
        console.warn("[draft delete] attachment file removal failed", error);
      })
    )
  );

  return NextResponse.json({ ok: true });
}

type ApprovalBody = {
  action:
    | "approved"
    | "rejected"
    | "submit"
    | "reraised"
    | "order_placed"
    | "mark_delivered"
    | "confirm_receipt"
    | "update_draft"
    | "request_alternate_quote"
    | "submit_alternate_quote"
    | "cancel_alternate_quote";
  remarks?: string;
  [key: string]: unknown;
};

const nextStatusOnApproval: Partial<Record<TicketStatus, TicketStatus>> = {
  PENDING_L1_APPROVAL: "PENDING_FH_APPROVAL",
  PENDING_FINANCE_APPROVAL: "PENDING_CFO_APPROVAL",
  PENDING_CFO_APPROVAL: "PENDING_CDO_APPROVAL",
  PENDING_CDO_APPROVAL: "ASSIGNED_TO_PRODUCTION",
};

async function shouldRouteThroughFinance(ticketId: string, ticketBomId?: string | null) {
  const summary = await queryOne<{ total: number; available: number; unknown: number }>(
    `SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE zoho_available IS TRUE)::int AS available,
      COUNT(*) FILTER (WHERE zoho_available IS NULL)::int AS unknown
     FROM ticket_line_items WHERE ticket_id = $1`,
    [ticketId]
  );
  const total = summary?.total ?? 0;
  if (total > 0) return summary?.available !== total || (summary?.unknown ?? 0) > 0;
  return !ticketBomId?.trim();
}

const roleAndTeamForStatus: Record<TicketStatus, { role: string; teamRequired: boolean } | null> = {
  PENDING_FH_APPROVAL: { role: "FUNCTIONAL_HEAD", teamRequired: true },
  PENDING_L1_APPROVAL: { role: "L1_APPROVER", teamRequired: true },
  PENDING_FINANCE_APPROVAL: { role: "FINANCE_APPROVER", teamRequired: false },
  PENDING_CFO_APPROVAL: { role: "CFO", teamRequired: false },
  PENDING_CDO_APPROVAL: { role: "CDO", teamRequired: false },
  DRAFT: null,
  ASSIGNED_TO_PRODUCTION: null,
  ORDER_PLACED: null,
  DELIVERED_TO_REQUESTER: null,
  CONFIRMED_BY_REQUESTER: null,
  CLOSED: null,
  REJECTED: null,
  PENDING_DOA_APPROVAL: null,
  RETURNED_FOR_DETAILS: null,
  WITHDRAWN: null,
};

async function handlePatch(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const ticketRow = await queryOne<{
    status: string;
    requesterId: string;
    requesterEmail: string | null;
    teamName: string;
    title: string;
    bomId: string | null;
    l1ManagerId: string | null;
    alternateQuoteState: string | null;
    flowVersion: string | null;
  }>(
    // flow_version is read through to_jsonb so this also works on a database without the DoA columns
    `SELECT t.status, t.requester_id AS "requesterId", u.email AS "requesterEmail", t.team_name AS "teamName", t.title,
      t.bom_id AS "bomId", t.l1_manager_id AS "l1ManagerId", t.alternate_quote_state AS "alternateQuoteState",
      to_jsonb(t)->>'flow_version' AS "flowVersion"
     FROM tickets t LEFT JOIN users u ON t.requester_id = u.id WHERE t.id = $1`,
    [id]
  );
  if (!ticketRow) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = (await req.json()) as ApprovalBody;
  // Requests on the DoA route are decided by their own approval steps (src/lib/doa/requests.ts), never by the older actions.
  if (ticketRow.flowVersion === "2" && ["approved", "rejected", "submit", "reraised", "update_draft"].includes(body.action ?? "")) {
    return NextResponse.json({ error: "This request follows the new approval route and cannot be changed this way." }, { status: 400 });
  }
  const activeRole = session.user.activeRole ?? getPrimaryRole(session.user.roles);
  const roles = activeRole ? [activeRole] : [];
  const userTeam = session.user.team ?? null;
  const ticket = ticketRow;
  const requesterEmail = ticket.requesterEmail?.trim().toLowerCase() ?? "";
  const sessionEmail = session.user.email.trim().toLowerCase();
  // the new screens go by who raised it, whichever profile they are working in
  const isRequester = (doaEnabled() && ticket.requesterId === session.user.id) ||
    isRequesterForActiveRole(activeRole, ticket.requesterId, session.user.id, requesterEmail, sessionEmail);
  const isProduction = activeRole === "PRODUCTION" || session.user.roles?.includes("PRODUCTION");

  const actingUser = session.user;
  const actingEmail = session.user.email;

  // Sends a request into approval and returns the stage it landed in. The starting stage depends on the team:
  // normally the L1 approver; the Department Head for teams with "skip L1" on (Admin > Approval routing); the CFO
  // for teams whose flow skips L1, Department Head and Finance (Advanced Procurement). Throws a user-facing
  // error (before anything changes) when the team's first approver does not exist.
  const startFirstApproval = async (opts: {
    teamName: string;
    l1ManagerId: string | null;
    title: string;
    fromStage: string;
    beforeMove?: () => Promise<void>;
  }): Promise<TicketStatus> => {
    const first = await resolveFirstApprovalStage(opts.teamName);
    const initialStatus: TicketStatus = first.status;
    if (opts.beforeMove) await opts.beforeMove();
    await query(
      `UPDATE tickets SET status = $1,
       urgent_reminder_due_at = CASE WHEN priority = 'URGENT' THEN now() + interval '48 hours' ELSE NULL END,
       updated_at = now() WHERE id = $2`,
      [initialStatus, id]
    );
    if (first.status === "PENDING_FINANCE_APPROVAL") {
      await logApproval({
        ticketId: id,
        userEmail: actingEmail,
        userId: actingUser.id,
        action: "stages_skipped",
        remarks: "L1 and Department Head approval skipped for this team",
      });
    } else if (first.skippedL1) {
      await logApproval({
        ticketId: id,
        userEmail: actingEmail,
        userId: actingUser.id,
        action: "l1_skipped",
        remarks: "L1 approval skipped for this team",
      });
    }
    const assignees = await getAssigneesForTeam(opts.teamName as TeamName, opts.l1ManagerId);
    const target =
      first.status === "PENDING_FINANCE_APPROVAL"
        ? {
            assignee: assignees.financeApprover,
            position: ROLE_POSITION_LABELS.FINANCE_APPROVER ?? "Finance Approval",
            trigger: "request_submitted_to_finance",
          }
        : first.status === "PENDING_FH_APPROVAL"
          ? { assignee: assignees.functionalHead, position: "Department Head", trigger: "request_submitted_to_fh" }
          : { assignee: assignees.l1Approver, position: "L1 Approver", trigger: "request_submitted_to_l1" };
    if (target.assignee?.email) {
      await logNotification({
        ticketId: id,
        type: "assignment",
        recipient: target.assignee.email,
        payload: {
          status: initialStatus,
          title: opts.title,
          currentStage: opts.fromStage,
          nextStage: STAGE_LABELS[initialStatus],
          actionBy: actorName(actingUser),
          approverPosition: target.position,
          approverName: assigneeLabel(target.position, target.assignee),
        },
        emailTrigger: target.trigger,
      });
    }
    // With no Department Head step, Production would never get its usual "Department Head approved" heads-up,
    // so it is sent as soon as the request is raised. Production can already view requests at the Finance stage.
    if (first.status === "PENDING_FINANCE_APPROVAL") {
      for (const email of await getProductionEmails()) {
        await logNotification({
          ticketId: id,
          type: "team_assignment",
          recipient: email,
          payload: {
            title: opts.title,
            currentStage: STAGE_LABELS[initialStatus],
            nextStage: STAGE_LABELS[initialStatus],
            actionBy: actorName(actingUser),
            approverPosition: "Procurement Team",
            approverName: "Procurement Team",
          },
          emailTrigger: "request_submitted_production_preview",
        });
      }
    }
    return initialStatus;
  };

  // Moves a REJECTED ticket back to its first approval stage. Shared by "reraised" (as is) and by
  // "update_draft" with resubmit: true (edited first), which passes the team / L1 manager / title just saved.
  const reraiseRejectedTicket = async (opts: {
    teamName: string;
    l1ManagerId: string | null;
    title: string;
    remarks?: string;
  }): Promise<TicketStatus> =>
    startFirstApproval({
      teamName: opts.teamName,
      l1ManagerId: opts.l1ManagerId,
      title: opts.title,
      fromStage: "Rejected",
      beforeMove: () =>
        logApproval({
          ticketId: id,
          userEmail: actingEmail,
          userId: actingUser.id,
          action: "reraised",
          remarks: opts.remarks,
        }),
    });

  if (body.action === "update_draft") {
    if (ticket.status !== "DRAFT" && ticket.status !== "REJECTED") {
      return NextResponse.json({ error: "Only draft or rejected tickets can be edited" }, { status: 400 });
    }
    if (!isRequester) {
      return NextResponse.json({ error: "Only the requester can edit this request" }, { status: 403 });
    }

    const lineItems = Array.isArray(body.lineItems) ? body.lineItems as Record<string, unknown>[] : [];
    const hasLineItems = lineItems.length > 0;
    const teamName = TEAM_NAMES.includes(body.teamName as TeamName) ? body.teamName as TeamName : ticket.teamName as TeamName;
    const costCurrency = COST_CURRENCIES.includes(body.costCurrency as (typeof COST_CURRENCIES)[number])
      ? body.costCurrency as (typeof COST_CURRENCIES)[number]
      : null;
    const priority = PRIORITIES.includes(body.priority as (typeof PRIORITIES)[number])
      ? body.priority as (typeof PRIORITIES)[number]
      : "MEDIUM";
    let l1ManagerId: string | null = null;
    if (teamName === "ENGINEERING") {
      const requestedManagerId = String(body.l1ManagerId ?? "").trim();
      const manager = requestedManagerId
        ? await queryOne<{ id: string }>(
            `SELECT id FROM users
             WHERE id = $1 AND status = true AND team = 'ENGINEERING'
               AND roles @> ARRAY['L1_APPROVER']::"UserRole"[]`,
            [requestedManagerId]
          )
        : null;
      if (!manager) {
        return NextResponse.json({ error: "Select an active Engineering L1 Manager." }, { status: 400 });
      }
      l1ManagerId = manager.id;
    }
    const title = String(body.title ?? "").trim();
    const requesterName = String(body.requesterName ?? "").trim();
    const department = String(body.department ?? "").trim();
    const needByDate = body.needByDate ? new Date(String(body.needByDate)) : null;
    const estimatedPODate = body.estimatedPODate ? new Date(String(body.estimatedPODate)) : null;
    const estimatedCostValue = Number(body.estimatedCost);
    const rateValue = body.rate == null || body.rate === "" ? null : Number(body.rate);
    const quantityValue = body.quantity == null || body.quantity === "" ? null : Number(body.quantity);

    if (!title || !requesterName || !department || !needByDate || Number.isNaN(needByDate.getTime())) {
      return NextResponse.json({ error: "Title, requester, project, and need-by date are required." }, { status: 400 });
    }
    if (!Number.isFinite(estimatedCostValue) || estimatedCostValue <= 0) {
      return NextResponse.json({ error: "Estimated cost must be greater than 0." }, { status: 400 });
    }

    const ticketComponentDescription = hasLineItems ? "Bulk items" : String(body.componentDescription ?? "").trim();
    const ticketItemName = hasLineItems
      ? "Refer below"
      : String(body.itemName ?? body.componentDescription ?? "").trim();
    const ticketBomId = hasLineItems
      ? String(lineItems[0]?.bomId ?? "").trim() || null
      : String(body.bomId ?? "").trim() || null;

    if (!hasLineItems && (!ticketComponentDescription || !ticketItemName || !rateValue || rateValue <= 0 || !quantityValue || quantityValue < 1)) {
      return NextResponse.json({ error: "Component, item, rate, and quantity are required for single-item drafts." }, { status: 400 });
    }

    await withTransaction(async (client) => {
      await queryClient(
        client,
        `UPDATE tickets SET
          title = $1, description = $2, requester_name = $3, department = $4,
          component_description = $5, item_name = $6, bom_id = $7, product_id = $8,
          brand_name_company = $9, preferred_supplier = $10, country_of_origin = $11,
          project_customer = $12, need_by_date = $13, charge_code = $14,
          cost_currency = $15, estimated_cost = $16, rate = $17, unit = $18,
          estimated_po_date = $19, place_of_delivery = $20, quantity = $21,
          deal_name = $22, team_name = $23, priority = $24, l1_manager_id = $25, updated_at = now()
         WHERE id = $26`,
        [
          title,
          String(body.description ?? "").trim() || null,
          requesterName,
          department,
          ticketComponentDescription || null,
          ticketItemName || null,
          ticketBomId,
          String(body.productId ?? "").trim() || null,
          hasLineItems ? null : String(body.brandNameCompany ?? "").trim() || null,
          hasLineItems ? null : String(body.preferredSupplier ?? "").trim() || null,
          hasLineItems ? null : String(body.countryOfOrigin ?? "").trim() || null,
          String(body.projectCustomer ?? "").trim() || null,
          needByDate,
          String(body.chargeCode ?? "").trim() || null,
          costCurrency,
          estimatedCostValue,
          hasLineItems ? Number(lineItems[0]?.costPerItem ?? 0) : rateValue,
          String(body.unit ?? "").trim() || null,
          estimatedPODate && !Number.isNaN(estimatedPODate.getTime()) ? estimatedPODate : null,
          String(body.placeOfDelivery ?? "").trim() || null,
          hasLineItems ? lineItems.reduce((sum, item) => sum + Number(item.quantity ?? 0), 0) : quantityValue,
          String(body.dealName ?? "").trim() || null,
          teamName,
          priority,
          l1ManagerId,
          id,
        ]
      );
      await queryClient(client, "DELETE FROM ticket_line_items WHERE ticket_id = $1", [id]);
      for (let i = 0; i < lineItems.length; i++) {
        const li = lineItems[i];
        await queryClient(
          client,
          `INSERT INTO ticket_line_items (
             ticket_id, sort_order, component_name, bom_id, cost_per_item, quantity, item_description,
             manufacturer, preferred_supplier, country_of_origin, extra_spares, remarks, zoho_available
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            id,
            i,
            String(li.componentName ?? "").trim() || null,
            String(li.bomId ?? "").trim() || null,
            Number(li.costPerItem ?? 0),
            Number(li.quantity ?? 1),
            String(li.itemDescription ?? "").trim() || null,
            String(li.manufacturer ?? "").trim() || null,
            String(li.preferredSupplier ?? "").trim() || null,
            String(li.countryOfOrigin ?? "").trim() || null,
            String(li.extraSpares ?? "").trim() || null,
            String(li.remarks ?? "").trim() || null,
            typeof li.zohoAvailable === "boolean" ? li.zohoAvailable : null,
          ]
        );
      }
    });
    // A rejected request can be corrected and sent back through approval in the same step.
    if (ticket.status === "REJECTED" && body.resubmit === true) {
      const resubmittedStatus = await reraiseRejectedTicket({
        teamName,
        l1ManagerId,
        title,
        remarks: "Details edited and re-submitted",
      });
      return NextResponse.json({ ok: true, id, status: resubmittedStatus });
    }
    return NextResponse.json({ ok: true, id, status: ticket.status });
  }

  if (body.action === "submit") {
    if (ticket.status !== "DRAFT") {
      return NextResponse.json({ error: "Only draft tickets can be submitted" }, { status: 400 });
    }
    if (!isRequester) {
      return NextResponse.json({ error: "Only the requester can submit" }, { status: 403 });
    }
    const initialStatus = await startFirstApproval({
      teamName: ticket.teamName,
      l1ManagerId: ticket.l1ManagerId,
      title: ticket.title,
      fromStage: "Draft",
    });
    return NextResponse.json({ ok: true, status: initialStatus });
  }

  if (body.action === "reraised") {
    if (ticket.status !== "REJECTED") {
      return NextResponse.json({ error: "Only rejected tickets can be re-raised" }, { status: 400 });
    }
    if (!isRequester) {
      return NextResponse.json({ error: "Only the requester can re-raise this request" }, { status: 403 });
    }
    const initialStatus = await reraiseRejectedTicket({
      teamName: ticket.teamName,
      l1ManagerId: ticket.l1ManagerId,
      title: ticket.title,
    });
    return NextResponse.json({ ok: true, status: initialStatus });
  }

  if (body.action === "order_placed") {
    // the new version asks for supplier, order number and amount, and re-checks the approval
    if (doaEnabled()) return NextResponse.json({ error: "Record the order on the request page." }, { status: 400 });
    if (ticket.status !== "ASSIGNED_TO_PRODUCTION" || !isProduction) {
      return NextResponse.json({ error: "Only Procurement Team can mark an order as placed" }, { status: 403 });
    }
    await query(
      `UPDATE tickets SET status = 'ORDER_PLACED',
       urgent_reminder_due_at = CASE WHEN priority = 'URGENT' THEN now() + interval '48 hours' ELSE NULL END,
       updated_at = now() WHERE id = $1`,
      [id]
    );
    await logApproval({
      ticketId: id,
      userEmail: session.user.email,
      userId: session.user.id,
      action: "order_placed",
    });
    const t = await queryOne<{ email: string | null }>(
      "SELECT u.email FROM tickets tk JOIN users u ON tk.requester_id = u.id WHERE tk.id = $1",
      [id]
    );
    if (t?.email) {
      await logNotification({
        ticketId: id,
        type: "order_placed",
        recipient: t.email,
        payload: {
          title: ticket.title,
          currentStage: "Assigned to Production",
          nextStage: "Order Placed",
          actionBy: actorName(session.user),
          approverPosition: "Requester",
          approverName: assigneeLabel("Requester", { name: null, email: t.email }),
        },
        emailTrigger: "production_marked_order_placed",
      });
    }
    return NextResponse.json({ ok: true, status: "ORDER_PLACED" });
  }

  if (body.action === "mark_delivered") {
    if (ticket.status !== "ORDER_PLACED" || !isProduction) {
      return NextResponse.json({ error: "Only Procurement Team can mark as delivered after the order is placed" }, { status: 403 });
    }
    await query(
      "UPDATE tickets SET status = 'DELIVERED_TO_REQUESTER', delivered_at = now(), urgent_reminder_due_at = NULL, updated_at = now() WHERE id = $1",
      [id]
    );
    await logApproval({
      ticketId: id,
      userEmail: session.user.email,
      userId: session.user.id,
      action: "mark_delivered",
    });
    const t = await queryOne<{ email: string | null }>(
      "SELECT u.email FROM tickets tk JOIN users u ON tk.requester_id = u.id WHERE tk.id = $1",
      [id]
    );
    if (t?.email) {
      await logNotification({
        ticketId: id,
        type: "delivered",
        recipient: t.email,
        payload: {
          title: ticket.title,
          currentStage: "Order Placed",
          nextStage: "Delivered to Requester",
          actionBy: actorName(session.user),
          approverPosition: "Requester",
          approverName: assigneeLabel("Requester", { name: null, email: t.email }),
        },
        emailTrigger: "production_marked_delivered",
      });
    }
    return NextResponse.json({ ok: true, status: "DELIVERED_TO_REQUESTER" });
  }

  if (body.action === "confirm_receipt") {
    if (ticket.status !== "DELIVERED_TO_REQUESTER" || !isRequester) {
      return NextResponse.json({ error: "Only the requester can confirm receipt" }, { status: 403 });
    }
    await query(
      "UPDATE tickets SET status = 'CLOSED', confirmed_at = now(), auto_closed_at = now(), urgent_reminder_due_at = NULL, updated_at = now() WHERE id = $1",
      [id]
    );
    await logApproval({
      ticketId: id,
      userEmail: session.user.email,
      userId: session.user.id,
      action: "confirm_receipt",
    });
    await logNotification({
      ticketId: id,
      type: "closure",
      recipient: session.user.email,
      payload: {
        title: ticket.title,
        currentStage: "Delivered to Requester",
        nextStage: "Closed",
        actionBy: actorName(session.user),
        approverPosition: "Not applicable",
        approverName: "Not applicable",
      },
      emailTrigger: "requester_confirmed_receipt",
    });
    return NextResponse.json({ ok: true, status: "CLOSED" });
  }

  if (body.action === "request_alternate_quote") {
    if (ticket.status !== "PENDING_FINANCE_APPROVAL" || activeRole !== "FINANCE_APPROVER") {
      return NextResponse.json({ error: "Only Finance Approval can request an alternate quote" }, { status: 403 });
    }
    await query(
      `UPDATE tickets SET alternate_quote_state = 'REQUESTED',
       alternate_quote_requested_at = now(), alternate_quote_requested_by = $1,
       alternate_quote_submitted_at = NULL, alternate_quote_submitted_by = NULL, alternate_quote_remarks = NULL,
       updated_at = now() WHERE id = $2`,
      [session.user.id, id]
    );
    await logApproval({
      ticketId: id,
      userEmail: session.user.email,
      userId: session.user.id,
      action: "request_alternate_quote",
    });
    const productionEmails = await getProductionEmails();
    for (const email of productionEmails) {
      await logNotification({
        ticketId: id,
        type: "alternate_quote_requested",
        recipient: email,
        payload: {
          title: ticket.title,
          currentStage: STAGE_LABELS[ticket.status] ?? ticket.status,
          nextStage: STAGE_LABELS[ticket.status] ?? ticket.status,
          actionBy: actorName(session.user),
          approverPosition: "Procurement Team",
          approverName: "Procurement Team",
        },
        emailTrigger: "finance_requested_alternate_quote",
      });
    }
    return NextResponse.json({ ok: true, status: ticket.status, alternateQuoteState: "REQUESTED" });
  }

  if (body.action === "submit_alternate_quote") {
    if (ticket.status !== "PENDING_FINANCE_APPROVAL" || !isProduction || ticket.alternateQuoteState !== "REQUESTED") {
      return NextResponse.json(
        { error: "There is no pending alternate quote request for Production to submit." },
        { status: 403 }
      );
    }
    const quoteRemarks = typeof body.remarks === "string" ? body.remarks.trim() : "";
    await query(
      `UPDATE tickets SET alternate_quote_state = 'SUBMITTED',
       alternate_quote_submitted_at = now(), alternate_quote_submitted_by = $1,
       alternate_quote_remarks = $2, updated_at = now() WHERE id = $3`,
      [session.user.id, quoteRemarks || null, id]
    );
    await logApproval({
      ticketId: id,
      userEmail: session.user.email,
      userId: session.user.id,
      action: "submit_alternate_quote",
      remarks: quoteRemarks || undefined,
    });
    const financeEmails = await getActiveUserEmailsByRole("FINANCE_APPROVER");
    for (const email of financeEmails) {
      await logNotification({
        ticketId: id,
        type: "alternate_quote_submitted",
        recipient: email,
        payload: {
          title: ticket.title,
          currentStage: STAGE_LABELS[ticket.status] ?? ticket.status,
          nextStage: STAGE_LABELS[ticket.status] ?? ticket.status,
          actionBy: actorName(session.user),
          approverPosition: "Finance Approval",
          approverName: "Finance Approval",
          quoteRemarks,
        },
        emailTrigger: "production_submitted_alternate_quote",
      });
    }
    return NextResponse.json({ ok: true, status: ticket.status, alternateQuoteState: "SUBMITTED" });
  }

  if (body.action === "cancel_alternate_quote") {
    if (
      ticket.status !== "PENDING_FINANCE_APPROVAL" ||
      ticket.alternateQuoteState !== "REQUESTED" ||
      (activeRole !== "FINANCE_APPROVER" && activeRole !== "SUPER_ADMIN")
    ) {
      return NextResponse.json(
        { error: "Only Finance Approval or an admin can cancel a pending alternate quote request." },
        { status: 403 }
      );
    }
    await query(
      `UPDATE tickets SET alternate_quote_state = NULL,
       alternate_quote_requested_at = NULL, alternate_quote_requested_by = NULL,
       alternate_quote_submitted_at = NULL, alternate_quote_submitted_by = NULL, alternate_quote_remarks = NULL,
       updated_at = now() WHERE id = $1`,
      [id]
    );
    await logApproval({
      ticketId: id,
      userEmail: session.user.email,
      userId: session.user.id,
      action: "cancel_alternate_quote",
    });
    return NextResponse.json({ ok: true, status: ticket.status, alternateQuoteState: null });
  }

  const status = ticket.status as TicketStatus;
  const allowed = roleAndTeamForStatus[status];
  if (!allowed || activeRole !== (allowed.role as UserRole)) {
    return NextResponse.json({ error: "Not your stage to approve" }, { status: 403 });
  }
  if (allowed.teamRequired && userTeam !== ticket.teamName) {
    return NextResponse.json({ error: "Ticket is not for your team" }, { status: 403 });
  }
  if (
    status === "PENDING_L1_APPROVAL" &&
    ticket.teamName === "ENGINEERING" &&
    ticket.l1ManagerId &&
    ticket.l1ManagerId !== session.user.id
  ) {
    return NextResponse.json({ error: "This request is assigned to another L1 Manager" }, { status: 403 });
  }
  if (status === "PENDING_FINANCE_APPROVAL" && ticket.alternateQuoteState === "REQUESTED") {
    return NextResponse.json(
      { error: "Approve/Reject is blocked until Production submits the requested alternate quote." },
      { status: 403 }
    );
  }
  if (body.action !== "approved" && body.action !== "rejected") {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  if (body.action === "rejected" && !(body.remarks?.trim())) {
    return NextResponse.json({ error: "Rejection remarks are mandatory" }, { status: 400 });
  }

  await logApproval({
    ticketId: id,
    userEmail: session.user.email,
    userId: session.user.id,
    action: body.action,
    remarks: body.remarks ?? undefined,
  });

  if (body.action === "rejected") {
    await query(
      `UPDATE tickets SET status = 'REJECTED', rejection_remarks = $1,
       rejected_by_name = $2, rejected_by_email = $3, rejected_at = now(),
       rejected_stage = $4, urgent_reminder_due_at = NULL, alternate_quote_state = NULL, updated_at = now()
       WHERE id = $5`,
      [
        body.remarks ?? null,
        actorName(session.user),
        session.user.email,
        STAGE_LABELS[status] ?? status,
        id,
      ]
    );
    const requester = await queryOne<{ email: string | null }>("SELECT email FROM users WHERE id = $1", [ticket.requesterId]);
    if (requester?.email) {
      await logNotification({
        ticketId: id,
        type: "approval_update",
        recipient: requester.email,
        payload: {
          rejectionRemarks: body.remarks ?? "",
          currentStage: STAGE_LABELS[status] ?? status,
          nextStage: "Rejected",
          actionBy: actorName(session.user),
          approverPosition: ROLE_POSITION_LABELS[activeRole as UserRole] ?? activeRole ?? "Approver",
          approverName: assigneeLabel(ROLE_POSITION_LABELS[activeRole as UserRole] ?? "Approver", {
            name: session.user.name ?? null,
            email: session.user.email,
          }),
        },
        emailTrigger: "request_rejected",
      });
    }
    return NextResponse.json({ ok: true, status: "REJECTED" });
  }

  const nextStatus =
    status === "PENDING_FH_APPROVAL"
      ? (await shouldRouteThroughFinance(id, ticket.bomId) ? "PENDING_FINANCE_APPROVAL" : "PENDING_CFO_APPROVAL")
      : nextStatusOnApproval[status];
  if (!nextStatus) return NextResponse.json({ ok: true, status: ticket.status });

  await query(
    `UPDATE tickets SET status = $1,
     urgent_reminder_due_at = CASE WHEN priority = 'URGENT' THEN now() + interval '48 hours' ELSE NULL END,
     alternate_quote_state = NULL, updated_at = now() WHERE id = $2`,
    [nextStatus, id]
  );

  if (status === "PENDING_FH_APPROVAL") {
    // Give Production a heads-up as soon as Department Head approval clears, well before the ticket
    // is actually assigned to them, so they can plan ahead. Read-only until ASSIGNED_TO_PRODUCTION.
    const productionPreviewEmails = await getProductionEmails();
    for (const email of productionPreviewEmails) {
      await logNotification({
        ticketId: id,
        type: "team_assignment",
        recipient: email,
        payload: {
          title: ticket.title,
          currentStage: STAGE_LABELS[nextStatus] ?? nextStatus,
          nextStage: STAGE_LABELS[nextStatus] ?? nextStatus,
          actionBy: actorName(session.user),
          approverPosition: "Procurement Team",
          approverName: "Procurement Team",
        },
        emailTrigger: "fh_approved_production_preview",
      });
    }
  }

  const assignees = await getAssigneesForTeam(ticket.teamName as TeamName, ticket.l1ManagerId);

  // The stage the ticket is actually sitting at right now (post-transition), used for every
  // "current stage" field below — using the pre-transition `status` here was the bug that made
  // emails still say e.g. "Pending L1 Approval" after L1 had already approved.
  const currentStageLabel = STAGE_LABELS[nextStatus] ?? nextStatus;

  const nextAssignee =
    nextStatus === "PENDING_FH_APPROVAL"
      ? assignees.functionalHead
      : nextStatus === "PENDING_L1_APPROVAL"
        ? assignees.l1Approver
        : nextStatus === "PENDING_FINANCE_APPROVAL"
          ? assignees.financeApprover
        : nextStatus === "PENDING_CFO_APPROVAL"
          ? assignees.cfo
          : nextStatus === "PENDING_CDO_APPROVAL"
            ? assignees.cdo
            : null;
  const nextRole =
    nextStatus === "PENDING_FH_APPROVAL"
      ? "FUNCTIONAL_HEAD"
      : nextStatus === "PENDING_FINANCE_APPROVAL"
        ? "FINANCE_APPROVER"
      : nextStatus === "PENDING_CFO_APPROVAL"
        ? "CFO"
        : nextStatus === "PENDING_CDO_APPROVAL"
          ? "CDO"
          : null;
  const nextPosition =
    nextStatus === "ASSIGNED_TO_PRODUCTION"
      ? "Procurement Team"
      : nextRole
        ? ROLE_POSITION_LABELS[nextRole as UserRole] ?? nextStatus
        : nextStatus;
  // The person/team who owns the ticket next — this is what the requester actually wants to
  // see as "Next owner". Previously this field was populated from the person who just approved,
  // which is why it never matched the real next approver.
  const nextOwnerName =
    nextStatus === "ASSIGNED_TO_PRODUCTION" ? "Procurement Team" : assigneeLabel(nextPosition, nextAssignee);

  if (requesterEmail) {
    await logNotification({
      ticketId: id,
      type: "approval_update",
      recipient: requesterEmail,
      payload: {
        title: ticket.title,
        status: nextStatus,
        currentStage: currentStageLabel,
        nextStage: currentStageLabel,
        actionBy: actorName(session.user),
        approverPosition: nextPosition,
        approverName: nextOwnerName,
      },
      emailTrigger: "request_approval_update",
    });
  }
  if (nextStatus === "ASSIGNED_TO_PRODUCTION") {
    const productionEmails = await getProductionEmails();
    for (const email of productionEmails) {
      await logNotification({
        ticketId: id,
        type: "team_assignment",
        recipient: email,
        payload: {
          title: ticket.title,
          status: nextStatus,
          currentStage: currentStageLabel,
          nextStage: currentStageLabel,
          actionBy: actorName(session.user),
          approverPosition: "Procurement Team",
          approverName: "Procurement Team",
        },
        emailTrigger: "cdo_approved_moved_to_production",
      });
    }
  } else if (nextAssignee?.email) {
    const emailTrigger =
      nextStatus === "PENDING_FH_APPROVAL"
        ? "l1_approved_moved_to_fh"
        : nextStatus === "PENDING_FINANCE_APPROVAL"
          ? "fh_approved_moved_to_finance"
        : nextStatus === "PENDING_CFO_APPROVAL"
          ? status === "PENDING_FINANCE_APPROVAL"
            ? "finance_approved_moved_to_cfo"
            : "fh_approved_moved_to_cfo"
          : nextStatus === "PENDING_CDO_APPROVAL"
            ? "cfo_approved_moved_to_cdo"
            : "request_submitted_to_l1";
    await logNotification({
      ticketId: id,
      type: "assignment",
      recipient: nextAssignee.email,
      payload: {
        status: nextStatus,
        title: ticket.title,
        currentStage: currentStageLabel,
        nextStage: currentStageLabel,
        approverPosition: nextPosition,
        approverName: nextOwnerName,
        actionBy: actorName(session.user),
      },
      emailTrigger,
    });
  }

  return NextResponse.json({ ok: true, status: nextStatus });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    return await handlePatch(req, context);
  } catch (e) {
    // Routing problems (e.g. no active CFO for this team's flow) are shown to the user as a clear message.
    if (isApprovalRoutingError(e)) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
