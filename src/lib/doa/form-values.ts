/** A saved request as the new request form wants it, for correcting it or for raising a copy. */
import { query, queryOne } from "@/lib/db";
import type { DoaFormValues } from "@/components/doa/DoaRequestForm";

/** The line added when an order came in above the approved amount; it belongs to that order, not to a copy. */
const PRICE_CHANGE = "Price change on order";

export async function loadFormValues(ticketId: string, requesterId: string): Promise<DoaFormValues | null> {
  const t = await queryOne<{
    title: string; department: string; description: string | null; needByDate: string | null; priority: string; teamName: string;
    expenseHead: string | null; budgetType: string | null; legalDocuments: boolean; currency: string | null; placeOfDelivery: string | null;
    itemName: string | null; quantity: number | null; estimatedCost: number | null; supplier: string | null;
  }>(
    `SELECT title, department, description, to_char(need_by_date, 'YYYY-MM-DD') AS need_by_date, priority, team_name, expense_head,
       budget_type, legal_documents, cost_currency AS currency, place_of_delivery, COALESCE(NULLIF(item_name, ''), NULLIF(component_description, '')) AS item_name,
       quantity, estimated_cost::float8 AS estimated_cost, preferred_supplier AS supplier
     FROM tickets WHERE id::text = $1 AND requester_id = $2`,
    [ticketId, requesterId]
  );
  if (!t) return null;
  const lines = await query<{ componentName: string | null; quantity: number; costPerItem: number | null; preferredSupplier: string | null; remarks: string | null; itemDescription: string | null; bomId: string | null }>(
    `SELECT component_name, quantity, cost_per_item::float8 AS cost_per_item, preferred_supplier, remarks, item_description, bom_id
     FROM ticket_line_items WHERE ticket_id::text = $1 ORDER BY sort_order`,
    [ticketId]
  );
  const items = lines.map((i) => ({
    name: i.componentName ?? "",
    quantity: String(i.quantity),
    price: i.costPerItem == null ? "" : String(i.costPerItem),
    supplier: i.preferredSupplier ?? "",
    description: i.itemDescription ?? "",
    partNumber: i.bomId ?? "",
    isCharge: !!i.remarks?.startsWith("Charge"),
  }));
  // a request with a single item and no line table, as the earlier form saved them
  if (items.length === 0) {
    const quantity = t.quantity ?? 1;
    items.push({ name: t.itemName ?? "", quantity: String(quantity), price: t.estimatedCost == null ? "" : String(Math.round((t.estimatedCost / quantity) * 100) / 100), supplier: t.supplier ?? "", description: "", partNumber: "", isCharge: false });
  }
  return {
    ticketId,
    title: t.title,
    department: t.department,
    description: t.description ?? "",
    needByDate: t.needByDate ?? "",
    priority: t.priority,
    teamName: t.teamName,
    expenseHead: t.expenseHead ?? "",
    budget: t.budgetType ?? "BUDGETED",
    legalDocuments: t.legalDocuments,
    currency: t.currency ?? "INR",
    placeOfDelivery: t.placeOfDelivery ?? "",
    items,
  };
}

export function asCopy(values: DoaFormValues): DoaFormValues {
  return { ...values, ticketId: undefined, needByDate: "", items: values.items.filter((i) => i.name !== PRICE_CHANGE) };
}
