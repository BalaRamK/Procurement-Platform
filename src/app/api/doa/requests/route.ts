import { NextRequest, NextResponse } from "next/server";
import { queryClient, queryOneClient, withTransaction } from "@/lib/db";
import { doaFailure, doaUser } from "@/lib/doa/http";
import { notifyFlow } from "@/lib/doa/notify";
import { draftSchema, firstIssue, requestSchema } from "@/lib/doa/request-body";
import { submitRequest } from "@/lib/doa/requests";
import { generateRequestId } from "@/lib/request-id";

/**
 * Creates (or updates a draft or returned) request and submits it. If it cannot be submitted, for example because a position
 * has nobody assigned, the draft is kept and its id returned with the reason, so nothing typed is lost.
 */
export async function POST(req: NextRequest) {
  const { user, response } = await doaUser();
  if (response) return response;
  if (user.roles.indexOf("REQUESTER") < 0 && user.roles.indexOf("SUPER_ADMIN") < 0) {
    return NextResponse.json({ error: "Only requesters can create requests" }, { status: 403 });
  }
  const raw = await req.json().catch(() => null);
  const parsed = raw?.saveOnly === true ? draftSchema.safeParse(raw) : requestSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  // a row nobody has typed into is not an item
  const data = { ...parsed.data, items: parsed.data.items.filter((i) => i.name || i.price > 0 || i.supplier || i.description || i.partNumber) };
  const team = user.team ?? data.teamName;
  if (!team) return NextResponse.json({ error: "Choose a team" }, { status: 400 });

  const items = data.items.filter((i) => !i.isCharge);
  const total = data.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const fields = [
    data.title || "Untitled request", data.description ?? null, data.department, data.needByDate || null, data.priority, data.currency, total || null,
    items.length === 1 ? items[0].name : "Refer below",
    items.length === 1 ? items[0].supplier ?? null : null,
    items.reduce((sum, i) => sum + i.quantity, 0),
    data.placeOfDelivery || null,
  ];

  let ticketId = data.ticketId;
  try {
    const requestId = ticketId ? null : await generateRequestId(team);
    ticketId = await withTransaction(async (client) => {
      let id = ticketId;
      if (id) {
        const updated = await queryOneClient<{ id: string }>(
          client,
          `UPDATE tickets SET title=$1, description=$2, department=$3, need_by_date=$4, priority=$5, cost_currency=$6, estimated_cost=$7,
             item_name=$8, component_description=$8, preferred_supplier=$9, quantity=$10, place_of_delivery=$11, expense_head=$12,
             budget_type=$13, legal_documents=$14, team_name=$17, updated_at=now()
           WHERE id=$15 AND requester_id=$16 AND status IN ('DRAFT','RETURNED_FOR_DETAILS') RETURNING id`,
          [...fields, data.expenseHead || null, data.budget, data.legalDocuments, id, user.id, team]
        );
        if (!updated) throw Object.assign(new Error("This request can no longer be edited."), { requestFlowErrorCode: "WRONG_STATE" });
        await queryClient(client, "DELETE FROM ticket_line_items WHERE ticket_id = $1", [id]);
      } else {
        const inserted = await queryOneClient<{ id: string }>(
          client,
          `INSERT INTO tickets (title, description, department, need_by_date, priority, cost_currency, estimated_cost, item_name,
             component_description, preferred_supplier, quantity, place_of_delivery, requester_name, team_name, request_id, requester_id,
             expense_head, budget_type, legal_documents, status, flow_version)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'DRAFT',2) RETURNING id`,
          [...fields, user.name ?? user.email, team, requestId, user.id, data.expenseHead || null, data.budget, data.legalDocuments]
        );
        id = inserted!.id;
      }
      for (let i = 0; i < data.items.length; i++) {
        const item = data.items[i];
        await queryClient(
          client,
          `INSERT INTO ticket_line_items (ticket_id, sort_order, component_name, cost_per_item, quantity, preferred_supplier, remarks, item_description, bom_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [id, i, item.name, item.price || null, item.quantity || 1, item.supplier ?? null, item.isCharge ? "Charge (duty, freight or similar)" : null,
            item.description || null, item.partNumber || null]
        );
      }
      return id;
    });

    if (data.saveOnly) return NextResponse.json({ id: ticketId });
    await submitRequest(ticketId!, null, user);
    await notifyFlow(ticketId!);
    return NextResponse.json({ id: ticketId });
  } catch (e) {
    const failure = doaFailure(e);
    const body = await failure.json();
    return NextResponse.json({ ...body, id: ticketId }, { status: failure.status });
  }
}
