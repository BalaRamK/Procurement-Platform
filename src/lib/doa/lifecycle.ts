/**
 * What can happen to a request besides an approval decision: withdrawn, ordered, reported as not received properly,
 * or chased. Same rules as requests.ts: one transaction with the ticket row locked, and permission is decided here.
 */
import type { PoolClient } from "pg";
import { queryClient, queryOneClient, withTransaction } from "@/lib/db";
import { lockTicket, log, planRequest, requestError, saveSteps, storedInput, type Actor } from "./requests";
import { startFlow } from "./workflow";
import { money } from "@/components/doa/ui";

/** An order this much above the approved amount goes back for approval. */
export const REAPPROVAL_MARGIN = 0.05;
export const needsReapproval = (ordered: number, approved: number) => ordered > approved * (1 + REAPPROVAL_MARGIN) + 0.005;

export type Person = Actor & { roles: string[] };
const isAdmin = (p: Person) => p.roles.indexOf("SUPER_ADMIN") >= 0;
export const isBuyer = (p: { roles: string[] }) => p.roles.indexOf("PRODUCTION") >= 0 || p.roles.indexOf("SUPER_ADMIN") >= 0;

/**
 * The requester may withdraw until the order is placed; an administrator may also cancel a placed order.
 * A draft was never submitted, so it is deleted instead.
 */
export function canWithdraw(status: string, isRequester: boolean, admin: boolean) {
  const beforeOrder = status.startsWith("PENDING_") || status === "RETURNED_FOR_DETAILS" || status === "ASSIGNED_TO_PRODUCTION";
  return (beforeOrder && (isRequester || admin)) || (status === "ORDER_PLACED" && admin);
}

export async function withdraw(ticketId: string, actor: Person, reason: string) {
  const note = reason.trim();
  return withTransaction(async (client) => {
    const ticket = await lockTicket(client, ticketId);
    if (!canWithdraw(ticket.status, ticket.requesterId === actor.id, isAdmin(actor))) {
      throw requestError("WRONG_STATE", "This request cannot be withdrawn now.");
    }
    if (!note) throw requestError("BAD_INPUT", "Say why you are withdrawing it.");
    // whoever was asked to decide, or already has, should hear that they no longer need to
    const involved = await queryClient<{ id: string }>(
      client,
      `SELECT DISTINCT COALESCE(acted_by, assignee_ids[1]) AS id FROM ticket_approval_steps
       WHERE ticket_id = $1 AND state IN ('ACTIVE','APPROVED')`,
      [ticketId]
    );
    await client.query("UPDATE ticket_approval_steps SET state = 'WAITING' WHERE ticket_id = $1 AND state = 'ACTIVE'", [ticketId]);
    await client.query(
      "UPDATE tickets SET status = 'WITHDRAWN', returned_step_key = NULL, rejection_remarks = NULL, urgent_reminder_due_at = NULL, updated_at = now() WHERE id = $1",
      [ticketId]
    );
    await log(client, ticketId, actor, "withdrawn", note);
    return {
      tell: involved.map((r) => r.id).filter((id) => id && id !== actor.id),
      // Procurement had it already
      tellBuyers: ticket.status === "ASSIGNED_TO_PRODUCTION" || ticket.status === "ORDER_PLACED",
    };
  });
}

export type Order = { supplier: string; number: string; orderDate: string; expectedDate: string; amount: number };

async function sendForApprovalAgain(client: PoolClient, ticketId: string, requesterId: string, team: string, extra: number) {
  await client.query(
    `INSERT INTO ticket_line_items (ticket_id, sort_order, component_name, cost_per_item, quantity, remarks)
     SELECT $1, COALESCE(max(sort_order), 0) + 1, 'Price change on order', $2, 1, 'Charge (duty, freight or similar)' FROM ticket_line_items WHERE ticket_id = $1`,
    [ticketId, extra]
  );
  const input = await storedInput(client, ticketId);
  const { route, steps, snapshot } = await planRequest(input, requesterId, team);
  await client.query("DELETE FROM ticket_approval_steps WHERE ticket_id = $1", [ticketId]);
  const result = startFlow(steps);
  await saveSteps(client, ticketId, result.steps);
  await client.query(
    "UPDATE tickets SET amount_inr = $2, largest_item_inr = $3, doa_snapshot = $4 WHERE id = $1",
    [ticketId, route.totalInr, route.largestItemInr, JSON.stringify({ ...snapshot, budget: input.budget, legalDocuments: input.legalDocuments })]
  );
  return result.outcome;
}

/** Records what was ordered. An order well above what was approved is not placed; it goes round the approvers again. */
export async function recordOrder(ticketId: string, actor: Person, order: Order) {
  if (!isBuyer(actor)) throw requestError("NOT_ALLOWED", "Only the Procurement Team can record an order.");
  return withTransaction(async (client) => {
    const ticket = await lockTicket(client, ticketId);
    if (ticket.status !== "ASSIGNED_TO_PRODUCTION") throw requestError("WRONG_STATE", "This request is not waiting to be ordered.");
    const t = (await queryOneClient<{ approved: number | null; currency: string | null; priority: string }>(
      client, "SELECT estimated_cost::float8 AS approved, cost_currency AS currency, priority FROM tickets WHERE id = $1", [ticketId]))!;
    const currency = t.currency ?? "INR";
    // a bulk-uploaded or older request may carry no total; there is then nothing to compare with
    const over = ticket.flowVersion === 2 && t.approved != null && needsReapproval(order.amount, t.approved);

    await client.query(
      `UPDATE tickets SET order_supplier = $2, order_number = $3, order_date = $4, order_expected_date = $5, order_amount = $6,
         order_recorded_by = $7, updated_at = now() WHERE id = $1`,
      [ticketId, order.supplier, order.number, order.orderDate, order.expectedDate, order.amount, actor.id]
    );

    if (over) {
      const outcome = await sendForApprovalAgain(client, ticketId, ticket.requesterId, ticket.teamName, Math.round((order.amount - t.approved!) * 100) / 100);
      await client.query(
        `UPDATE tickets SET status = $2, estimated_cost = $3,
           urgent_reminder_due_at = CASE WHEN priority = 'URGENT' THEN now() + interval '48 hours' ELSE NULL END WHERE id = $1`,
        [ticketId, outcome === "APPROVED" ? "ASSIGNED_TO_PRODUCTION" : "PENDING_DOA_APPROVAL", order.amount]
      );
      await log(client, ticketId, actor, "order_over_amount", `The order is ${money(order.amount, currency)}; ${money(t.approved, currency)} was approved.`);
      return { reapproval: true };
    }

    await client.query(
      `UPDATE tickets SET status = 'ORDER_PLACED',
         urgent_reminder_due_at = CASE WHEN priority = 'URGENT' THEN now() + interval '48 hours' ELSE NULL END WHERE id = $1`,
      [ticketId]
    );
    await log(client, ticketId, actor, "order_placed", `${order.number} with ${order.supplier}, ${money(order.amount, currency)}`);
    return { reapproval: false };
  });
}

/** The requester says what arrived is missing something or damaged: it goes back to "ordered" for Procurement to sort out. */
export async function reportProblem(ticketId: string, actor: Person, note: string) {
  const what = note.trim();
  return withTransaction(async (client) => {
    const ticket = await lockTicket(client, ticketId);
    if (ticket.requesterId !== actor.id) throw requestError("NOT_REQUESTER", "Only the requester can report this.");
    if (ticket.status !== "DELIVERED_TO_REQUESTER") throw requestError("WRONG_STATE", "This request has not been marked delivered.");
    if (!what) throw requestError("BAD_INPUT", "Say what is missing or damaged.");
    await client.query("UPDATE tickets SET status = 'ORDER_PLACED', delivered_at = NULL, updated_at = now() WHERE id = $1", [ticketId]);
    await log(client, ticketId, actor, "delivery_problem", what);
  });
}

/** A nudge from the requester (or an administrator), at most once a day. The caller sends the email. */
export async function remind(ticketId: string, actor: Person) {
  return withTransaction(async (client) => {
    const ticket = await lockTicket(client, ticketId);
    if (ticket.requesterId !== actor.id && !isAdmin(actor)) throw requestError("NOT_REQUESTER", "Only the requester can send a reminder.");
    if (["PENDING_DOA_APPROVAL", "ASSIGNED_TO_PRODUCTION", "ORDER_PLACED"].indexOf(ticket.status) < 0) {
      throw requestError("WRONG_STATE", "Nobody needs reminding about this request.");
    }
    const done = await queryOneClient<{ id: string }>(
      client, "UPDATE tickets SET reminded_at = now() WHERE id = $1 AND (reminded_at IS NULL OR reminded_at < now() - interval '24 hours') RETURNING id", [ticketId]);
    if (!done) throw requestError("BAD_INPUT", "A reminder went out in the last 24 hours.");
    await log(client, ticketId, actor, "reminded", null);
  });
}
