/**
 * Database side of the DoA request flow: submit, approve, reject, send back, re-submit. Permission to act comes from the
 * request's own steps (the assignees), never from the caller's say-so. Every function runs in one transaction with the
 * ticket row locked, so two approvers acting at once cannot overwrite each other.
 */
import type { PoolClient } from "pg";
import { query, queryClient, queryOneClient, withTransaction } from "@/lib/db";
import { buildSnapshot, planRoute, resolveRoute, routeChanged } from "./engine";
import { loadDoaConfig, loadPositionHolders } from "./store";
import { splitFlag, SPLIT_WINDOW_DAYS, type SplitCandidate } from "./split";
import type { RequestInput, RouteStep } from "./types";
import { approve, reject, resume, sendBack, startFlow, type FlowOutcome, type FlowStep } from "./workflow";

export type RequestFlowErrorCode = "NOT_FOUND" | "WRONG_STATE" | "NOT_REQUESTER" | "MISSING_HOLDERS" | "RESOLUTION_REQUIRED" | "LEGAL_FILE_REQUIRED" | "OWN_REQUEST";
export type Actor = { id: string; email: string };
export type Decision = "approve" | "reject" | "redo";

function requestError(code: RequestFlowErrorCode, message: string) {
  return Object.assign(new Error(message), { requestFlowErrorCode: code });
}

const STATUS: Record<FlowOutcome, string> = {
  PENDING: "PENDING_DOA_APPROVAL",
  APPROVED: "ASSIGNED_TO_PRODUCTION",
  REJECTED: "REJECTED",
  RETURNED: "RETURNED_FOR_DETAILS",
};

type Ticket = { id: string; teamName: string; status: string; flowVersion: number; requesterId: string; returnedStepKey: string | null };

async function lockTicket(client: PoolClient, ticketId: string) {
  const ticket = await queryOneClient<Ticket>(
    client,
    "SELECT id, team_name, status, flow_version, requester_id, returned_step_key FROM tickets WHERE id = $1 FOR UPDATE",
    [ticketId]
  );
  if (!ticket) throw requestError("NOT_FOUND", "Request not found.");
  return ticket;
}

export async function loadSteps(client: PoolClient, ticketId: string): Promise<FlowStep[]> {
  const rows = await queryClient<{
    stepKey: string; role: FlowStep["role"]; positionCode: string; label: string; kind: FlowStep["kind"]; stepGroup: string | null;
    state: FlowStep["state"]; assigneeIds: string[]; coveredBy: string | null; actedBy: string | null;
  }>(
    client,
    `SELECT step_key, role, position_code, label, kind, step_group, state, assignee_ids::text[] AS assignee_ids, covered_by, acted_by
     FROM ticket_approval_steps WHERE ticket_id = $1 ORDER BY seq`,
    [ticketId]
  );
  return rows.map((r) => ({
    key: r.stepKey, role: r.role, position: r.positionCode, label: r.label, kind: r.kind, group: r.stepGroup, state: r.state,
    status: r.state === "SKIPPED" ? "SKIPPED_REQUESTER" : r.state === "COVERED" ? "COVERED" : "PENDING",
    assigneeIds: r.assigneeIds,
    actedBy: r.actedBy,
    ...(r.coveredBy ? { coveredBy: r.coveredBy } : {}),
  }));
}

/** Writes the steps back. Who acted and why is stamped only on the steps named in `acted`; reopened steps are cleared. */
async function saveSteps(client: PoolClient, ticketId: string, steps: FlowStep[], acted?: { keys: string[]; by: string; remarks: string | null }) {
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const stamp = acted && acted.keys.indexOf(s.key) >= 0 ? acted : null;
    const reopened = s.state === "WAITING" || s.state === "ACTIVE";
    await client.query(
      `INSERT INTO ticket_approval_steps (ticket_id, seq, step_key, role, position_code, label, kind, step_group, state, assignee_ids, covered_by, acted_by, acted_at, remarks)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::uuid[],$11,$12, CASE WHEN $12::uuid IS NULL THEN NULL ELSE now() END, $13)
       ON CONFLICT (ticket_id, step_key) DO UPDATE SET
         seq = EXCLUDED.seq, state = EXCLUDED.state, assignee_ids = EXCLUDED.assignee_ids, covered_by = EXCLUDED.covered_by,
         acted_by = CASE WHEN $14 THEN NULL ELSE COALESCE(EXCLUDED.acted_by, ticket_approval_steps.acted_by) END,
         acted_at = CASE WHEN $14 THEN NULL ELSE COALESCE(EXCLUDED.acted_at, ticket_approval_steps.acted_at) END,
         remarks = CASE WHEN $14 THEN NULL ELSE COALESCE(EXCLUDED.remarks, ticket_approval_steps.remarks) END`,
      [ticketId, i, s.key, s.role, s.position, s.label, s.kind, s.group, s.state, s.assigneeIds, s.coveredBy ?? null, stamp?.by ?? null, stamp?.remarks ?? null, reopened]
    );
  }
}

async function log(client: PoolClient, ticketId: string, actor: Actor, action: string, remarks: string | null) {
  await client.query("INSERT INTO approval_logs (ticket_id, user_email, user_id, action, remarks) VALUES ($1,$2,$3,$4,$5)", [
    ticketId, actor.email, actor.id, action, remarks,
  ]);
}

export async function planRequest(input: RequestInput, requesterId: string, team?: string | null) {
  const [config, holders] = await Promise.all([loadDoaConfig(), loadPositionHolders(team)]);
  const route = planRoute(input, config);
  const { steps, missing } = resolveRoute(route.steps, holders, await profileIds(requesterId));
  if (missing.length > 0) {
    const names = missing.map((code) => config.positionLabels[code] ?? code).join(", ");
    throw requestError("MISSING_HOLDERS", `Nobody can approve as: ${names}. Ask an administrator to assign this in User access.`);
  }
  return { route, steps, snapshot: buildSnapshot(route, config), thresholds: config.thresholds };
}

/** All user ids of the same person (profiles share an email), so nobody can approve their own request from another one. */
async function profileIds(userId: string) {
  const rows = await query<{ id: string }>("SELECT id FROM users WHERE lower(email) = (SELECT lower(email) FROM users WHERE id = $1)", [userId]);
  return [userId].concat(rows.map((r) => r.id).filter((id) => id !== userId));
}

/** The routing input rebuilt from what is stored, so the route always matches the request as saved. */
async function storedInput(client: PoolClient, ticketId: string): Promise<RequestInput> {
  const t = await queryOneClient<{ expenseHead: string | null; budgetType: RequestInput["budget"] | null; legalDocuments: boolean; currency: string | null }>(
    client,
    "SELECT expense_head, budget_type, legal_documents, cost_currency AS currency FROM tickets WHERE id = $1",
    [ticketId]
  );
  const items = await queryClient<{ amount: number; remarks: string | null }>(
    client,
    "SELECT (cost_per_item * quantity)::float8 AS amount, remarks FROM ticket_line_items WHERE ticket_id = $1",
    [ticketId]
  );
  return {
    expenseHead: t?.expenseHead ?? "",
    budget: t?.budgetType ?? "BUDGETED",
    legalDocuments: !!t?.legalDocuments,
    items: items.map((i) => ({ amount: i.amount, currency: (t?.currency ?? "INR") as "INR", isCharge: !!i.remarks?.startsWith("Charge") })),
  };
}

/**
 * Re-reads who holds each position for every step still to be decided, after holders or users change, so a request is never
 * stuck with someone who has left and a removed person can no longer approve.
 */
export async function refreshPendingAssignees() {
  const tickets = await query<{ id: string; teamName: string; requesterId: string }>(
    "SELECT id, team_name, requester_id FROM tickets WHERE flow_version = 2 AND status IN ('PENDING_DOA_APPROVAL','RETURNED_FOR_DETAILS')"
  );
  for (const t of tickets) {
    const [holders, own] = await Promise.all([loadPositionHolders(t.teamName), profileIds(t.requesterId)]);
    const steps = await query<{ id: string; positionCode: string }>(
      "SELECT id, position_code FROM ticket_approval_steps WHERE ticket_id = $1 AND state IN ('WAITING','ACTIVE')",
      [t.id]
    );
    for (const step of steps) {
      const holder = holders[step.positionCode];
      const people = holder ? [holder.primary].concat(holder.alternates).filter((id) => own.indexOf(id) < 0) : [];
      await query("UPDATE ticket_approval_steps SET assignee_ids = $2::uuid[] WHERE id = $1 AND state IN ('WAITING','ACTIVE')", [step.id, people]);
    }
  }
}

/** Looks for recent requests by the same person for the same item or supplier that together cross a limit. */
async function findSplit(client: PoolClient, ticketId: string, requesterId: string, totalInr: number, thresholds: { label: string; amountInr: number }[], expenseHead: string) {
  const keys = `ARRAY(SELECT x FROM (
      SELECT component_name AS x FROM ticket_line_items WHERE ticket_id = t.id
      UNION SELECT preferred_supplier FROM ticket_line_items WHERE ticket_id = t.id
      UNION SELECT t.item_name UNION SELECT t.preferred_supplier) k WHERE x IS NOT NULL AND x <> '' AND x <> 'Refer below')`;
  const mine = await queryOneClient<{ items: string[] }>(client, `SELECT ${keys} AS items FROM tickets t WHERE t.id = $1`, [ticketId]);
  const others = await queryClient<SplitCandidate>(
    client,
    `SELECT t.id, t.request_id, t.amount_inr::float8 AS amount_inr, ${keys} AS items FROM tickets t
     WHERE (t.requester_id = $1 OR (t.department, t.expense_head) = (SELECT department, $4::text FROM tickets WHERE id = $2)) AND t.id <> $2 AND t.flow_version = 2 AND t.status <> 'REJECTED' AND t.amount_inr IS NOT NULL
       AND t.created_at > now() - make_interval(days => $3)`,
    [requesterId, ticketId, SPLIT_WINDOW_DAYS, expenseHead]
  );
  return splitFlag(totalInr, mine?.items ?? [], others, thresholds);
}

/**
 * Sends a draft into the DoA flow, or re-sends one that was returned for details. Only the requester can do this.
 * A returned request whose route is unchanged goes back one step; if the route changed it starts again from the first step.
 */
export async function submitRequest(ticketId: string, given: RequestInput | null, actor: Actor) {
  return withTransaction(async (client) => {
    const ticket = await lockTicket(client, ticketId);
    if (ticket.requesterId !== actor.id) throw requestError("NOT_REQUESTER", "Only the requester can submit this request.");
    const returned = ticket.status === "RETURNED_FOR_DETAILS";
    if (ticket.status !== "DRAFT" && !returned) throw requestError("WRONG_STATE", "This request cannot be submitted again.");

    const input = given ?? (await storedInput(client, ticketId));
    if (input.legalDocuments) {
      const file = await queryOneClient(client, "SELECT id FROM ticket_attachments WHERE ticket_id = $1 LIMIT 1", [ticketId]);
      if (!file) throw requestError("LEGAL_FILE_REQUIRED", "Attach the documents for Legal before submitting.");
    }
    const { route, steps, snapshot, thresholds } = await planRequest(input, ticket.requesterId, ticket.teamName);
    const split = await findSplit(client, ticketId, ticket.requesterId, route.totalInr, thresholds, input.expenseHead);

    let result = startFlow(steps);
    let restarted = false;
    if (returned && ticket.returnedStepKey) {
      const before = await loadSteps(client, ticketId);
      // a different head, budget status or Legal flag is a different request, even when the steps happen to match
      const previous = await queryOneClient<{ changed: boolean }>(
        client,
        "SELECT (doa_snapshot->>'expenseHead' IS DISTINCT FROM $2 OR doa_snapshot->>'budget' IS DISTINCT FROM $3 OR doa_snapshot->>'legalDocuments' IS DISTINCT FROM $4) AS changed FROM tickets WHERE id = $1",
        [ticketId, input.expenseHead, input.budget, String(input.legalDocuments)]
      );
      if (previous?.changed || routeChanged(before as RouteStep[], route.steps)) {
        restarted = true;
        await client.query("DELETE FROM ticket_approval_steps WHERE ticket_id = $1", [ticketId]);
      } else {
        result = resume(before, ticket.returnedStepKey, steps);
      }
    }
    await saveSteps(client, ticketId, result.steps);

    await client.query(
      `UPDATE tickets SET flow_version = 2, status = $2, expense_head = $3, budget_type = $4, legal_documents = $5,
         amount_inr = $6, largest_item_inr = $7, doa_snapshot = $8, returned_step_key = NULL, rejection_remarks = NULL,
         urgent_reminder_due_at = CASE WHEN priority = 'URGENT' THEN now() + interval '48 hours' ELSE NULL END, updated_at = now()
       WHERE id = $1`,
      [ticketId, STATUS[result.outcome], input.expenseHead, input.budget, input.legalDocuments, route.totalInr, route.largestItemInr, JSON.stringify({ ...snapshot, budget: input.budget, legalDocuments: input.legalDocuments, split })]
    );
    await log(client, ticketId, actor, returned ? "resubmitted" : "submitted", restarted ? "Approval route changed; started again from the first step." : null);
    return { status: STATUS[result.outcome], steps: result.steps, restarted };
  });
}

/** An approver's decision on the step that is waiting for them. */
export async function decide(ticketId: string, decision: Decision, actor: Actor, remarks = "") {
  return withTransaction(async (client) => {
    const ticket = await lockTicket(client, ticketId);
    if (ticket.flowVersion !== 2 || ticket.status !== "PENDING_DOA_APPROVAL") {
      throw requestError("WRONG_STATE", "This request is not waiting for approval.");
    }
    if ((await profileIds(ticket.requesterId)).indexOf(actor.id) >= 0) throw requestError("OWN_REQUEST", "You cannot decide your own request.");
    const before = await loadSteps(client, ticketId);
    const board = before.find((s) => s.state === "ACTIVE" && s.kind === "BOARD_WAIT" && s.assigneeIds.indexOf(actor.id) >= 0);
    if (board && decision === "approve") {
      const file = await queryOneClient(client, `SELECT id FROM ticket_attachments WHERE ticket_id = $1 AND uploaded_by = $2 AND created_at >
           COALESCE((SELECT max(acted_at) FROM ticket_approval_steps WHERE ticket_id = $1 AND state = 'APPROVED'), 'epoch') LIMIT 1`, [ticketId, actor.id]);
      if (!file) throw requestError("RESOLUTION_REQUIRED", "Attach the Board resolution to the request before confirming it.");
    }
    const result: { steps: FlowStep[]; outcome: FlowOutcome; returnedKey?: string } =
      decision === "approve" ? approve(before, actor.id) : decision === "reject" ? reject(before, actor.id, remarks) : sendBack(before, actor.id, remarks);

    // the steps this decision actually changed
    const keys = result.steps.filter((s) => ["APPROVED", "REJECTED", "RETURNED"].indexOf(s.state) >= 0 && before.some((b) => b.key === s.key && b.state === "ACTIVE")).map((s) => s.key);
    const note = remarks.trim() || null;
    await saveSteps(client, ticketId, result.steps, { keys, by: actor.id, remarks: note });
    await client.query(
      `UPDATE tickets SET status = $2, returned_step_key = $3, rejection_remarks = $4, updated_at = now(),
         urgent_reminder_due_at = CASE WHEN priority = 'URGENT' AND $5::boolean THEN now() + interval '48 hours' ELSE NULL END
       WHERE id = $1`,
      [ticketId, STATUS[result.outcome], result.returnedKey ?? null, decision === "approve" ? null : note, result.outcome !== "REJECTED"]
    );
    if (decision === "reject") {
      await client.query(
        `UPDATE tickets SET rejected_by_name = u.name, rejected_by_email = u.email, rejected_at = now(), rejected_stage = $3
         FROM users u WHERE tickets.id = $1 AND u.id = $2`,
        [ticketId, actor.id, before.filter((s) => keys.indexOf(s.key) >= 0).map((s) => s.label).join(" and ")]
      );
    }
    await log(client, ticketId, actor, decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "returned", note);
    return { status: STATUS[result.outcome], steps: result.steps };
  });
}
