import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { query, queryClient, queryOne, withTransaction } from "@/lib/db";
import { z } from "zod";
import {
  type TeamName,
  type TicketStatus,
  TEAM_NAMES,
  COST_CURRENCIES,
  PRIORITIES,
  getPrimaryRole,
} from "@/types/db";
import { logNotification } from "@/lib/notifications";
import { generateRequestId } from "@/lib/request-id";
import { doaEnabled } from "@/lib/doa/enabled";

const lineItemSchema = z.object({
  slNo: z.number().int().min(0).optional(),
  componentName: z.string().trim().min(1, "Component name is required"),
  bomId: z.string().optional(),
  costPerItem: z.number().min(0),
  quantity: z.number().int().min(1),
  itemDescription: z.string().optional(),
  manufacturer: z.string().optional(),
  preferredSupplier: z.string().optional(),
  countryOfOrigin: z.string().optional(),
  extraSpares: z.string().optional(),
  remarks: z.string().optional(),
  zohoAvailable: z.boolean().optional(),
});

const createSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().optional(),
  requesterName: z.string().trim().min(1),
  department: z.string().trim().min(1),
  componentDescription: z.string().optional(),
  bomId: z.string().optional(),
  productId: z.string().optional(),
  itemName: z.string().optional(),
  brandNameCompany: z.string().optional(),
  preferredSupplier: z.string().optional(),
  countryOfOrigin: z.string().optional(),
  projectCustomer: z.string().optional(),
  needByDate: z.string().trim().min(1, "Need by date is required"),
  chargeCode: z.string().optional(),
  costCurrency: z.enum(COST_CURRENCIES).optional(),
  estimatedCost: z.number().min(0).optional(),
  rate: z.number().positive().optional(),
  unit: z.string().optional(),
  estimatedPODate: z.string().optional(),
  placeOfDelivery: z.string().optional(),
  quantity: z.number().int().positive().optional(),
  dealName: z.string().optional(),
  teamName: z.enum(TEAM_NAMES),
  priority: z.enum(PRIORITIES).default("MEDIUM"),
  l1ManagerId: z.string().uuid().optional(),
  lineItems: z.array(lineItemSchema).optional(),
}).superRefine((data, ctx) => {
  const hasLineItems = Array.isArray(data.lineItems) && data.lineItems.length > 0;
  if (hasLineItems) return;

  const componentName = data.componentDescription?.trim();
  const itemName = data.itemName?.trim() || componentName;
  if (!componentName) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["componentDescription"],
      message: "Component name is required",
    });
  }
  if (!itemName) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["itemName"],
      message: "Item name is required",
    });
  }
  if (!data.rate || data.rate <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["rate"],
      message: "Cost per item must be greater than 0",
    });
  }
  if (!data.estimatedCost || data.estimatedCost <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["estimatedCost"],
      message: "Estimated cost must be greater than 0",
    });
  }
});

const TICKET_COLS = `id, request_id AS "requestId", title, description, requester_name AS "requesterName", department,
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
  FROM tickets t
  LEFT JOIN users u ON t.requester_id = u.id`;

function mapRowWithRequester(row: Record<string, unknown>) {
  const { rId, rEmail, rName, ...ticket } = row;
  return {
    ...ticket,
    requester: rId != null ? { id: rId, email: rEmail, name: rName } : null,
  };
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const role = session.user.activeRole ?? getPrimaryRole(session.user.roles);
  const userId = session.user.id;
  const userTeam = session.user.team ?? null;

  if (role === "REQUESTER") {
    const rows = await query<Record<string, unknown>>(
      `SELECT ${TICKET_COLS} FROM tickets WHERE requester_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return NextResponse.json(rows);
  }

  if (role === "SUPER_ADMIN") {
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} ORDER BY t.created_at DESC`
    );
    return NextResponse.json(rows.map(mapRowWithRequester));
  }

  if (role === "VERTICAL_OWNER" && userTeam) {
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE t.team_name = $1 ORDER BY t.created_at DESC`,
      [userTeam]
    );
    return NextResponse.json(rows.map(mapRowWithRequester));
  }

  if (role === "FUNCTIONAL_HEAD" && userTeam) {
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE t.status = 'PENDING_FH_APPROVAL' AND t.team_name = $1 ORDER BY t.updated_at DESC`,
      [userTeam]
    );
    return NextResponse.json(rows.map(mapRowWithRequester));
  }

  if (role === "L1_APPROVER" && userTeam) {
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE t.status = 'PENDING_L1_APPROVAL' AND t.team_name = $1
       AND ($1::text <> 'ENGINEERING' OR t.l1_manager_id IS NULL OR t.l1_manager_id = $2)
       ORDER BY t.updated_at DESC`,
      [userTeam, session.user.id]
    );
    return NextResponse.json(rows.map(mapRowWithRequester));
  }

  const statusMap: Record<string, TicketStatus> = {
    FINANCE_APPROVER: "PENDING_FINANCE_APPROVAL",
    CFO: "PENDING_CFO_APPROVAL",
    CDO: "PENDING_CDO_APPROVAL",
  };
  if (role === "PRODUCTION") {
    // Includes read-only preview statuses (Finance/CFO/CDO approval, once Department Head has approved)
    // alongside the actionable ones, so Production can see what's coming before it's assigned to them.
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE t.status IN (
         'PENDING_FINANCE_APPROVAL', 'PENDING_CFO_APPROVAL', 'PENDING_CDO_APPROVAL',
         'ASSIGNED_TO_PRODUCTION', 'ORDER_PLACED', 'DELIVERED_TO_REQUESTER'
       ) ORDER BY t.updated_at DESC`
    );
    return NextResponse.json(rows.map(mapRowWithRequester));
  }
  const status = statusMap[role];
  if (status) {
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE t.status = $1 ORDER BY t.updated_at DESC`,
      [status]
    );
    return NextResponse.json(rows.map(mapRowWithRequester));
  }

  return NextResponse.json([]);
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const activeRole = session.user.activeRole ?? getPrimaryRole(session.user.roles);
  if (activeRole !== "REQUESTER" && activeRole !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Only requesters can create tickets" }, { status: 403 });
  }

  if (doaEnabled()) return NextResponse.json({ error: "Use the new request form." }, { status: 400 });

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", details: parsed.error.flatten() }, { status: 400 });
  }

  const data = { ...parsed.data };
  const needByDate = data.needByDate ? new Date(data.needByDate) : null;
  const estimatedPODate = data.estimatedPODate ? new Date(data.estimatedPODate) : null;
  const lineItems = data.lineItems;
  delete (data as Record<string, unknown>).needByDate;
  delete (data as Record<string, unknown>).estimatedPODate;
  delete (data as Record<string, unknown>).lineItems;

  const effectiveTeamName =
    activeRole === "SUPER_ADMIN" ? data.teamName : session.user.team ?? data.teamName;
  let l1ManagerId: string | null = null;
  if (effectiveTeamName === "ENGINEERING") {
    if (!data.l1ManagerId) {
      return NextResponse.json({ error: "L1 Manager is required for Engineering requests." }, { status: 400 });
    }
    const manager = await queryOne<{ id: string }>(
      `SELECT id FROM users
       WHERE id = $1 AND status = true AND team = 'ENGINEERING'
         AND roles @> ARRAY['L1_APPROVER']::"UserRole"[]`,
      [data.l1ManagerId]
    );
    if (!manager) {
      return NextResponse.json({ error: "Select an active Engineering L1 Manager." }, { status: 400 });
    }
    l1ManagerId = manager.id;
  }

  const requestId = await generateRequestId(effectiveTeamName);

  let ticketEstimatedCost = data.estimatedCost ?? null;
  let ticketComponentDescription = data.componentDescription?.trim() || null;
  let ticketItemName = data.itemName?.trim() || ticketComponentDescription;
  let ticketBrandNameCompany = data.brandNameCompany ?? null;
  let ticketPreferredSupplier = data.preferredSupplier ?? null;
  let ticketCountryOfOrigin = data.countryOfOrigin ?? null;
  let ticketBomId = data.bomId ?? null;
  let ticketRate = data.rate ?? null;
  let ticketQuantity = data.quantity ?? null;

  if (lineItems && lineItems.length > 0) {
    ticketEstimatedCost = lineItems.reduce((sum, li) => sum + li.costPerItem * li.quantity, 0);
    ticketComponentDescription = "Bulk items";
    ticketItemName = "Refer below";
    ticketBrandNameCompany = null;
    ticketPreferredSupplier = null;
    ticketCountryOfOrigin = null;
    ticketBomId = lineItems[0].bomId ?? null;
    ticketRate = lineItems[0].costPerItem;
    ticketQuantity = lineItems.reduce((s, li) => s + li.quantity, 0);
  }

  try {
    const ticket = await withTransaction(async (client) => {
      const rows = await queryClient<{ id: string; title: string }>(
        client,
        `INSERT INTO tickets (
          title, description, requester_name, department, component_description, item_name, bom_id, product_id,
          brand_name_company, preferred_supplier, country_of_origin, project_customer, need_by_date, charge_code,
          cost_currency, estimated_cost, rate, unit, estimated_po_date, place_of_delivery, quantity, deal_name,
          team_name, priority, status, request_id, requester_id, l1_manager_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, 'DRAFT', $25, $26, $27)
        RETURNING id, title`,
        [
          data.title,
          data.description ?? null,
          data.requesterName,
          data.department,
          ticketComponentDescription,
          ticketItemName,
          ticketBomId,
          data.productId ?? null,
          ticketBrandNameCompany,
          ticketPreferredSupplier,
          ticketCountryOfOrigin,
          data.projectCustomer ?? null,
          needByDate,
          data.chargeCode ?? null,
          data.costCurrency ?? null,
          ticketEstimatedCost,
          ticketRate,
          data.unit ?? null,
          estimatedPODate,
          data.placeOfDelivery ?? null,
          ticketQuantity,
          data.dealName ?? null,
          effectiveTeamName,
          data.priority ?? "MEDIUM",
          requestId,
          session.user.id,
          l1ManagerId,
        ]
      );
      const inserted = rows[0];
      if (!inserted) {
        throw new Error("Insert failed");
      }

      if (lineItems && lineItems.length > 0) {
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
              inserted.id,
              i,
              li.componentName ?? null,
              li.bomId ?? null,
              li.costPerItem,
              li.quantity,
              li.itemDescription ?? null,
              li.manufacturer ?? null,
              li.preferredSupplier ?? null,
              li.countryOfOrigin ?? null,
              li.extraSpares ?? null,
              li.remarks ?? null,
              li.zohoAvailable ?? null,
            ]
          );
        }
      }

      return inserted;
    });

    await logNotification({
      ticketId: ticket.id,
      type: "on_creation",
      recipient: session.user.email ?? "",
      payload: { title: ticket.title },
    });

    const full = await query<Record<string, unknown>>(
      `SELECT ${TICKET_COLS} FROM tickets WHERE id = $1`,
      [ticket.id]
    );
    return NextResponse.json(full[0]);
  } catch (error) {
    console.error("[POST /api/requests]", error);
    const dbError = error as { code?: string; message?: string };
    if (dbError.code === "42703" || dbError.code === "42P01") {
      return NextResponse.json(
        {
          error: "Request creation is blocked by a database schema mismatch.",
          details: "The database is missing one or more required ticket fields. Apply the latest schema or migrations and try again.",
        },
        { status: 500 }
      );
    }
    return NextResponse.json(
      {
        error: "Failed to create request",
        details: dbError.message ?? "Unexpected error",
      },
      { status: 500 }
    );
  }
}
