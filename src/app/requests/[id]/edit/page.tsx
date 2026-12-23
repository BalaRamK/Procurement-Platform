import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { PurchaseRequestForm } from "@/components/requests/PurchaseRequestForm";
import { isRequesterForActiveRole } from "@/lib/tickets";
import { getPrimaryRole } from "@/types/db";
import { DoaRequestForm } from "@/components/doa/DoaRequestForm";
import { doaEnabled } from "@/lib/doa/enabled";
import type { CostCurrency, Priority, TeamName } from "@/types/db";

function dateInput(value: unknown) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function toText(value: unknown) {
  return value == null ? "" : String(value);
}

export default async function EditDraftRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/auth/signin");

  const { id } = await params;
  const ticket = await queryOne<Record<string, unknown>>(
    `SELECT t.id, t.title, t.description, t.requester_name AS "requesterName", t.department,
      t.component_description AS "componentDescription", t.item_name AS "itemName",
      t.brand_name_company AS "brandNameCompany", t.preferred_supplier AS "preferredSupplier",
      t.country_of_origin AS "countryOfOrigin", t.bom_id AS "bomId", t.product_id AS "productId",
      t.project_customer AS "projectCustomer", t.need_by_date AS "needByDate",
      t.charge_code AS "chargeCode", t.cost_currency AS "costCurrency", t.estimated_cost AS "estimatedCost",
      t.rate, t.unit, t.estimated_po_date AS "estimatedPoDate", t.place_of_delivery AS "placeOfDelivery",
      t.quantity, t.deal_name AS "dealName", t.team_name AS "teamName", t.priority, t.status,
      t.l1_manager_id AS "l1ManagerId",
      t.rejection_remarks AS "rejectionRemarks", t.rejected_by_name AS "rejectedByName",
      t.requester_id AS "requesterId", u.email AS "requesterEmail",
      to_jsonb(t) AS "row"
     FROM tickets t LEFT JOIN users u ON u.id = t.requester_id
     WHERE t.id = $1`,
    [id]
  );
  if (!ticket) notFound();
  // Requests on the DoA route have their own form; only drafts and returned requests can be edited.
  const row = ticket.row as { flow_version?: number; expense_head?: string; budget_type?: string; legal_documents?: boolean };
  if (row.flow_version === 2) {
    const editable = ticket.status === "DRAFT" || ticket.status === "RETURNED_FOR_DETAILS";
    if (!doaEnabled() || !editable || ticket.requesterId !== session.user.id) redirect(`/requests/${id}`);
    const items = await query<{ componentName: string; quantity: number; costPerItem: string; preferredSupplier: string | null; remarks: string | null }>(
      "SELECT component_name, quantity, cost_per_item, preferred_supplier, remarks FROM ticket_line_items WHERE ticket_id = $1 ORDER BY sort_order",
      [id]
    );
    return (
      <DoaRequestForm
        userTeam={session.user.team ?? null}
        returnNote={ticket.status === "RETURNED_FOR_DETAILS" ? toText(ticket.rejectionRemarks) : null}
        initial={{
          ticketId: id,
          title: toText(ticket.title),
          department: toText(ticket.department),
          description: toText(ticket.description),
          needByDate: dateInput(ticket.needByDate),
          priority: toText(ticket.priority) || "MEDIUM",
          teamName: toText(ticket.teamName),
          expenseHead: row.expense_head ?? "",
          budget: row.budget_type ?? "BUDGETED",
          legalDocuments: !!row.legal_documents,
          currency: toText(ticket.costCurrency) || "INR",
          items: items.map((i) => ({
            name: i.componentName,
            quantity: String(i.quantity),
            price: String(Number(i.costPerItem)),
            supplier: i.preferredSupplier ?? "",
            isCharge: !!i.remarks?.startsWith("Charge"),
          })),
        }}
      />
    );
  }
  // Drafts can be edited; rejected requests can be corrected and re-submitted.
  if (ticket.status !== "DRAFT" && ticket.status !== "REJECTED") redirect(`/requests/${id}`);
  const isRejected = ticket.status === "REJECTED";

  const activeRole = session.user.activeRole ?? getPrimaryRole(session.user.roles);
  const requesterEmail = toText(ticket.requesterEmail).trim().toLowerCase();
  const sessionEmail = session.user.email?.trim().toLowerCase() ?? "";
  const isRequester = isRequesterForActiveRole(activeRole, toText(ticket.requesterId), session.user.id, requesterEmail, sessionEmail);
  if (!isRequester) redirect(`/requests/${id}`);

  const lineItems = await query<Record<string, unknown>>(
    `SELECT sort_order AS "sortOrder", component_name AS "componentName", bom_id AS "bomId",
      cost_per_item AS "costPerItem", quantity, item_description AS "itemDescription",
      manufacturer, preferred_supplier AS "preferredSupplier", country_of_origin AS "countryOfOrigin",
      extra_spares AS "extraSpares", remarks, zoho_available AS "zohoAvailable"
     FROM ticket_line_items WHERE ticket_id = $1 ORDER BY sort_order ASC`,
    [id]
  );

  return (
    <PurchaseRequestForm
      requesterName={toText(ticket.requesterName)}
      requesterEmail={requesterEmail}
      requesterTeam={(session.user.team ?? ticket.teamName) as TeamName}
      canChooseTeam={false}
      mode="edit"
      ticketId={id}
      resubmit={isRejected}
      rejectionNote={
        isRejected && toText(ticket.rejectionRemarks)
          ? { remarks: toText(ticket.rejectionRemarks), by: toText(ticket.rejectedByName) }
          : undefined
      }
      initialValues={{
        title: toText(ticket.title),
        description: toText(ticket.description),
        requesterName: toText(ticket.requesterName),
        department: toText(ticket.department),
        componentDescription: toText(ticket.componentDescription),
        bomId: toText(ticket.bomId),
        productId: toText(ticket.productId),
        itemName: toText(ticket.itemName),
        brandNameCompany: toText(ticket.brandNameCompany),
        preferredSupplier: toText(ticket.preferredSupplier),
        countryOfOrigin: toText(ticket.countryOfOrigin),
        projectCustomer: toText(ticket.projectCustomer),
        needByDate: dateInput(ticket.needByDate),
        chargeCode: toText(ticket.chargeCode),
        costCurrency: (ticket.costCurrency || "INR") as CostCurrency,
        estimatedCost: toText(ticket.estimatedCost),
        rate: toText(ticket.rate),
        unit: toText(ticket.unit),
        estimatedPODate: dateInput(ticket.estimatedPoDate),
        placeOfDelivery: toText(ticket.placeOfDelivery),
        quantity: toText(ticket.quantity || "1"),
        dealName: toText(ticket.dealName),
        teamName: ticket.teamName as TeamName,
        priority: ticket.priority as Priority,
        l1ManagerId: toText(ticket.l1ManagerId),
        lineItems: lineItems.map((row, index) => ({
          slNo: Number(row.sortOrder ?? index) + 1,
          componentName: toText(row.componentName),
          bomId: toText(row.bomId),
          costPerItem: Number(row.costPerItem ?? 0),
          quantity: Number(row.quantity ?? 1),
          itemDescription: toText(row.itemDescription),
          manufacturer: toText(row.manufacturer),
          preferredSupplier: toText(row.preferredSupplier),
          countryOfOrigin: toText(row.countryOfOrigin),
          extraSpares: toText(row.extraSpares),
          remarks: toText(row.remarks),
          zohoAvailable: typeof row.zohoAvailable === "boolean" ? row.zohoAvailable : undefined,
        })),
      }}
    />
  );
}
