/**
 * Database side of the DoA request flow: submit, approve, reject, send back, re-submit. Permission to act comes from the
 * request's own steps (the assignees), never from the caller's say-so. Every function runs in one transaction with the
 * ticket row locked, so two approvers acting at once cannot overwrite each other.
 */
import type { PoolClient } from "pg";
import { query, queryClient, queryOneClient, withTransaction } from "@/lib/db";
import { describeChanges, type Snapshot } from "./changes";
import { buildSnapshot, planRoute, resolveRoute, routeChanged } from "./engine";
import { loadDoaConfig, loadPositionHolders } from "./store";
import { splitFlag, SPLIT_WINDOW_DAYS, type SplitCandidate } from "./split";
import type { RequestInput, RouteStep } from "./types";
import { activate, approve, reject, resume, sendBack, startFlow, type FlowOutcome, type FlowStep } from "./workflow";

export type RequestFlowErrorCode = "NOT_FOUND" | "WRONG_STATE" | "NOT_REQUESTER" | "MISSING_HOLDERS" | "RESOLUTION_REQUIRED" | "LEGAL_FILE_REQUIRED" | "OWN_REQUEST" | "BAD_ASSIGNEE" | "BAD_INPUT" | "NOT_ALLOWED" | "BUDGET_UNCONFIRMED";
export type Actor = { id: string; email: string };
export type Decision = "approve" | "reject" | "redo";

export function requestError(code: RequestFlowErrorCode, message: string) {
  return Object.assign(new Error(message), { requestFlowErrorCode: code });
}

const STATUS: Record<FlowOutcome, string> = {
  PENDING: "PENDING_DOA_APPROVAL",
  APPROVED: "ASSIGNED_TO_PRODUCTION",
  REJECTED: "REJECTED",
  RETURNED: "RETURNED_FOR_DETAILS",
};

type Ticket = { id: string; teamName: string; status: string; flowVersion: number; requesterId: string; returnedStepKey: string | null };
export type Budget = "BUDGETED" | "UNBUDGETED";

export async function lockTicket(client: PoolClient, ticketId: string) {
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
export async function saveSteps(client: PoolClient, ticketId: string, steps: FlowStep[], acted?: { keys: string[]; by: string; remarks: string | null }) {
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
         remarks = CASE WHEN $14 THEN NULL ELSE COALESCE(EXCLUDED.remarks, ticket_approval_steps.remarks) END,
         reassigned_by = CASE WHEN ticket_approval_steps.assignee_ids = EXCLUDED.assignee_ids THEN ticket_approval_steps.reassigned_by END`,
      [ticketId, i, s.key, s.role, s.position, s.label, s.kind, s.group, s.state, s.assigneeIds, s.coveredBy ?? null, stamp?.by ?? null, stamp?.remarks ?? null, reopened]
    );
  }
}

export async function log(client: PoolClient, ticketId: string, actor: Actor, action: string, remarks: string | null) {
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
export async function storedInput(client: PoolClient, ticketId: string): Promise<RequestInput> {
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
      // a step an administrator handed to someone stays with them for as long as their account is active
      `SELECT s.id, s.position_code FROM ticket_approval_steps s WHERE s.ticket_id = $1 AND s.state IN ('WAITING','ACTIVE')
         AND (s.reassigned_by IS NULL OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = s.assignee_ids[1] AND u.status = true))`,
      [t.id]
    );
    for (const step of steps) {
      const holder = holders[step.positionCode];
      const people = holder ? [holder.primary].concat(holder.alternates).filter((id) => own.indexOf(id) < 0) : [];
      await query("UPDATE ticket_approval_steps SET assignee_ids = $2::uuid[], reassigned_by = NULL WHERE id = $1 AND state IN ('WAITING','ACTIVE')", [step.id, people]);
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
     WHERE (t.requester_id = $1 OR (t.department, t.expense_head) = (SELECT department, $4::text FROM tickets WHERE id = $2)) AND t.id <> $2 AND t.flow_version = 2 AND t.status::text NOT IN ('REJECTED','WITHDRAWN') AND t.amount_inr IS NOT NULL
       AND t.created_at > now() - make_interval(days => $3)`,
    [requesterId, ticketId, SPLIT_WINDOW_DAYS, expenseHead]
  );
  return splitFlag(totalInr, mine?.items ?? [], others, thresholds);
}

/** The request as it stands, for comparing before and after a send back. */
async function takeSnapshot(client: PoolClient, ticketId: string): Promise<Snapshot> {
  const t = await queryOneClient<Omit<Snapshot, "items" | "files">>(
    client,
    `SELECT title, description AS reason, department, to_char(need_by_date, 'YYYY-MM-DD') AS need_by, priority::text AS priority,
       place_of_delivery AS deliver_to, COALESCE(cost_currency::text, 'INR') AS currency,
       (SELECT label FROM doa_expense_heads h WHERE h.code = t.expense_head) AS expense_head, budget_type AS budget, legal_documents AS legal
     FROM tickets t WHERE id = $1`,
    [ticketId]
  );
  const items = await queryClient<Snapshot["items"][number]>(
    client,
    `SELECT component_name AS name, quantity::float8 AS quantity, cost_per_item::float8 AS price, preferred_supplier AS supplier,
       item_description AS description, bom_id AS part_number FROM ticket_line_items WHERE ticket_id = $1 ORDER BY sort_order`,
    [ticketId]
  );
  const files = await queryClient<{ name: string }>(client, "SELECT original_name AS name FROM ticket_attachments WHERE ticket_id = $1 ORDER BY created_at", [ticketId]);
  return { ...t!, items, files: files.map((f) => f.name) };
}

/**
 * Sends a draft into the DoA flow, or re-sends one that was returned for details. Only the requester can do this.
 * A returned request goes back one step. It starts again from the first step if the route changed or the amount went
 * up, so nobody's approval of a smaller amount carries over to a larger one.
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
    let restarted: string | null = null;
    if (returned && ticket.returnedStepKey) {
      const before = await loadSteps(client, ticketId);
      // a different head, budget status or Legal flag is a different request, even when the steps happen to match
      const previous = await queryOneClient<{ changed: boolean; higher: boolean }>(
        client,
        "SELECT (doa_snapshot->>'expenseHead' IS DISTINCT FROM $2 OR doa_snapshot->>'budget' IS DISTINCT FROM $3 OR doa_snapshot->>'legalDocuments' IS DISTINCT FROM $4) AS changed, COALESCE($5::numeric(16,2) > amount_inr, false) AS higher FROM tickets WHERE id = $1",
        [ticketId, input.expenseHead, input.budget, String(input.legalDocuments), route.totalInr]
      );
      if (previous?.changed || routeChanged(before as RouteStep[], route.steps)) restarted = "Approval route changed";
      else if (previous?.higher) restarted = "The amount went up";
      if (restarted) {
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
    const notes = restarted ? [`${restarted}; started again from the first step.`] : [];
    if (returned) {
      const before = (await queryOneClient<{ snapshot: Snapshot | null }>(client, "SELECT returned_snapshot AS snapshot FROM tickets WHERE id = $1", [ticketId]))?.snapshot;
      // a request sent back before this was recorded has nothing to compare with
      if (before) {
        const changes = describeChanges(before, await takeSnapshot(client, ticketId));
        notes.push(...(changes.length > 0 ? changes : ["Nothing was changed."]));
      }
    }
    await log(client, ticketId, actor, returned ? "resubmitted" : "submitted", notes.join("\n") || null);
    return { status: STATUS[result.outcome], steps: result.steps, restarted: !!restarted };
  });
}

/** An approver's decision on the step that is waiting for them. */
export async function decide(ticketId: string, decision: Decision, actor: Actor, remarks = "", budget?: Budget) {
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
    let result: { steps: FlowStep[]; outcome: FlowOutcome; returnedKey?: string } =
      decision === "approve" ? approve(before, actor.id) : decision === "reject" ? reject(before, actor.id, remarks) : sendBack(before, actor.id, remarks);

    // the steps this decision actually changed
    const keys = result.steps.filter((s) => ["APPROVED", "REJECTED", "RETURNED"].indexOf(s.state) >= 0 && before.some((b) => b.key === s.key && b.state === "ACTIVE")).map((s) => s.key);
    const note = remarks.trim() || null;
    // Finance says whether the money is really budgeted, rather than taking the requester's word for it
    const finance = decision === "approve" && before.some((s) => s.role === "FC" && keys.indexOf(s.key) >= 0);
    if (finance && !budget) throw requestError("BUDGET_UNCONFIRMED", "Confirm whether this is budgeted before approving.");
    await saveSteps(client, ticketId, result.steps, { keys, by: actor.id, remarks: note });
    if (finance) result = (await applyBudget(client, ticket, actor, budget!)) ?? result;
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
    if (result.outcome === "RETURNED") {
      await client.query("UPDATE tickets SET returned_snapshot = $2 WHERE id = $1", [ticketId, JSON.stringify(await takeSnapshot(client, ticketId))]);
    }
    await log(client, ticketId, actor, decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "returned", note);
    return { status: STATUS[result.outcome], steps: result.steps };
  });
}

/**
 * When Finance's answer differs from the requester's, the route is worked out again for the corrected budget status.
 * An approval, and an administrator's choice of person, belong to the position: the same position keeps them wherever it
 * now sits, and every position the new route adds is still asked. Returns null when nothing changed.
 */
async function applyBudget(client: PoolClient, ticket: Ticket, actor: Actor, budget: Budget) {
  const input = await storedInput(client, ticket.id);
  if (input.budget === budget) return null;
  await client.query("UPDATE tickets SET budget_type = $2 WHERE id = $1", [ticket.id, budget]);
  const plan = await planRequest({ ...input, budget }, ticket.requesterId, ticket.teamName);
  const old = await queryClient<{ positionCode: string; state: string; assigneeIds: string[]; actedBy: string | null; actedAt: Date | null; remarks: string | null; reassignedBy: string | null }>(
    client,
    "SELECT position_code, state, assignee_ids::text[] AS assignee_ids, acted_by, acted_at, remarks, reassigned_by FROM ticket_approval_steps WHERE ticket_id = $1",
    [ticket.id]
  );
  const was = (position: string) => old.find((o) => o.positionCode === position);
  const merged = activate(
    plan.steps.map((s): FlowStep => {
      const had = was(s.position);
      if (had?.state === "APPROVED") return { ...s, state: "APPROVED", actedBy: had.actedBy, assigneeIds: had.assigneeIds };
      return { ...s, state: s.status === "SKIPPED_REQUESTER" ? "SKIPPED" : "WAITING", actedBy: null, assigneeIds: had?.reassignedBy ? had.assigneeIds : s.assigneeIds };
    })
  );
  // the rows are written afresh: a place in the route can now belong to a different position
  await client.query("DELETE FROM ticket_approval_steps WHERE ticket_id = $1", [ticket.id]);
  await saveSteps(client, ticket.id, merged.steps);
  for (const s of merged.steps) {
    const had = was(s.position);
    if (!had) continue;
    const done = s.state === "APPROVED";
    await client.query(
      "UPDATE ticket_approval_steps SET acted_by = $3, acted_at = $4, remarks = $5, reassigned_by = $6 WHERE ticket_id = $1 AND step_key = $2",
      [ticket.id, s.key, done ? had.actedBy : null, done ? had.actedAt : null, done ? had.remarks : null, had.reassignedBy]
    );
  }
  await client.query(
    "UPDATE tickets SET doa_snapshot = doa_snapshot || $2::jsonb WHERE id = $1",
    [ticket.id, JSON.stringify({ ...plan.snapshot, budget, legalDocuments: input.legalDocuments })]
  );
  const word = (b: Budget) => (b === "BUDGETED" ? "Budgeted" : "Unbudgeted");
  await log(client, ticket.id, actor, "budget_changed", `Finance changed the budget status from ${word(input.budget)} to ${word(budget)}.`);
  return merged;
}

/**
 * An administrator hands a step that has not been decided to a named person. The rules that protect an approval still
 * apply: not the requester, not twice by the same person, and not both halves of a joint approval.
 */
export async function reassign(ticketId: string, stepKey: string, toUserId: string, actor: Actor, reason: string) {
  return withTransaction(async (client) => {
    const ticket = await lockTicket(client, ticketId);
    if (ticket.flowVersion !== 2 || ticket.status !== "PENDING_DOA_APPROVAL") {
      throw requestError("WRONG_STATE", "This request is not waiting for approval.");
    }
    const requester = await profileIds(ticket.requesterId);
    if (requester.indexOf(actor.id) >= 0) throw requestError("OWN_REQUEST", "You cannot change who approves your own request.");
    const person = await queryOneClient<{ name: string }>(client, "SELECT COALESCE(name, email) AS name FROM users WHERE id = $1 AND status = true", [toUserId]);
    if (!person) throw requestError("BAD_ASSIGNEE", "Choose an active user.");
    if (requester.indexOf(toUserId) >= 0) throw requestError("BAD_ASSIGNEE", "The requester cannot approve their own request.");

    const steps = await loadSteps(client, ticketId);
    const step = steps.find((s) => s.key === stepKey && (s.state === "ACTIVE" || s.state === "WAITING"));
    if (!step) throw requestError("WRONG_STATE", "That step has already been decided.");
    const same = await profileIds(toUserId);
    if (steps.some((s) => s.state === "APPROVED" && s.actedBy && same.indexOf(s.actedBy) >= 0)) {
      throw requestError("BAD_ASSIGNEE", `${person.name} has already approved this request. One person approves only once.`);
    }
    if (step.group && steps.some((s) => s.key !== step.key && s.group === step.group && s.assigneeIds.length > 0 && same.indexOf(s.assigneeIds[0]) >= 0)) {
      throw requestError("BAD_ASSIGNEE", `${person.name} already holds the other half of this joint approval.`);
    }
    if (step.assigneeIds.length === 1 && step.assigneeIds[0] === toUserId) throw requestError("BAD_ASSIGNEE", `${person.name} already has this step.`);

    const before = await queryOneClient<{ name: string }>(client, "SELECT COALESCE(name, email) AS name FROM users WHERE id = $1", [step.assigneeIds[0] ?? null]);
    await client.query("UPDATE ticket_approval_steps SET assignee_ids = ARRAY[$3::uuid], reassigned_by = $4 WHERE ticket_id = $1 AND step_key = $2", [ticketId, stepKey, toUserId, actor.id]);
    await client.query("UPDATE tickets SET updated_at = now() WHERE id = $1", [ticketId]);
    await log(client, ticketId, actor, "reassigned", `${step.label}: ${before?.name ?? "nobody"} to ${person.name}. ${reason.trim()}`);
    return { active: step.state === "ACTIVE" };
  });
}
