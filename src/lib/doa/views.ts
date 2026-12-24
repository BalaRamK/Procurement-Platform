/**
 * What each person sees in the new design's Inbox and Requests screens. The rules are the same as canViewTicket and
 * hasTicketInvolvement (tickets.ts, ticket-access.ts), written as SQL so lists and counts agree with what a request page allows.
 */
import { query, queryOne } from "@/lib/db";
import { skippedStatusesForTeam } from "@/lib/team-flow";
import { TEAM_NAMES, type TeamName, type UserRole } from "@/types/db";

export type Viewer = { id: string; role: UserRole | null; team: TeamName | null };

export type TicketRow = {
  id: string; requestId: string | null; title: string; description: string | null; requesterId: string; requesterName: string;
  team: string; project: string; priority: string; status: string; flow: number; amount: number | null; currency: string; itemCurrency: string;
  needBy: string | null; days: number; step: string | null; holder: string | null; items: number; updatedAt: Date; since: Date;
};

/**
 * When the current wait began: the last submission or return, or the last approval of an earlier stage. Other changes to the
 * ticket (a reminder, a reassignment, the other half of a joint approval) do not restart it, so updated_at cannot be used.
 */
const SINCE = `COALESCE(GREATEST(
    (SELECT max(a.created_at) FROM approval_logs a WHERE a.ticket_id = t.id
       AND (a.action IN ('submitted','resubmitted','returned','reraised','order_over_amount','delivery_problem') OR (t.flow_version = 1 AND a.action = 'approved'))),
    (SELECT max(p.acted_at) FROM ticket_approval_steps p WHERE p.ticket_id = t.id AND p.state = 'APPROVED'
       AND NOT EXISTS (SELECT 1 FROM ticket_approval_steps c WHERE c.ticket_id = t.id AND c.state = 'ACTIVE' AND c.step_group = p.step_group))
  ), t.created_at)`;

const COLS = `t.id, t.request_id, t.title, t.description, t.requester_id, t.requester_name, t.team_name AS team, t.department AS project,
  t.priority, t.status, t.flow_version::int AS flow,
  COALESCE(t.amount_inr, t.estimated_cost)::float8 AS amount,
  CASE WHEN t.amount_inr IS NOT NULL THEN 'INR' ELSE COALESCE(t.cost_currency::text, 'INR') END AS currency,
  COALESCE(t.cost_currency::text, 'INR') AS item_currency,
  to_char(t.need_by_date, 'DD Mon YYYY') AS need_by, GREATEST(0, current_date - ${SINCE}::date)::int AS days, ${SINCE} AS since, t.updated_at,
  (SELECT string_agg(s.label, ' and ' ORDER BY s.seq) FROM ticket_approval_steps s WHERE s.ticket_id = t.id AND s.state = 'ACTIVE') AS step,
  (SELECT string_agg(COALESCE(u.name, u.email), ' and ' ORDER BY s.seq) FROM ticket_approval_steps s JOIN users u ON u.id = s.assignee_ids[1]
     WHERE s.ticket_id = t.id AND s.state = 'ACTIVE') AS holder,
  GREATEST(1, (SELECT count(*) FROM ticket_line_items l WHERE l.ticket_id = t.id))::int AS items`;

const OLD_STAGE: Partial<Record<UserRole, string>> = {
  FUNCTIONAL_HEAD: "PENDING_FH_APPROVAL", L1_APPROVER: "PENDING_L1_APPROVAL", FINANCE_APPROVER: "PENDING_FINANCE_APPROVAL",
  CFO: "PENDING_CFO_APPROVAL", CDO: "PENDING_CDO_APPROVAL",
};

/** A team name safe to put in SQL text, or null. */
const teamSql = (v: Viewer) => (v.team && TEAM_NAMES.includes(v.team) ? `t.team_name = '${v.team}'` : "false");

/** Requests on the earlier route that wait at this person's stage. */
function oldTurn(v: Viewer) {
  const stage = v.role && OLD_STAGE[v.role];
  if (!stage) return "false";
  const team = v.role === "FUNCTIONAL_HEAD" || v.role === "L1_APPROVER" ? ` AND ${teamSql(v)}` : "";
  const manager = v.role === "L1_APPROVER" ? " AND (t.team_name <> 'ENGINEERING' OR t.l1_manager_id IS NULL OR t.l1_manager_id = $1)" : "";
  return `(t.status = '${stage}'${team}${manager})`;
}

const MY_STEP = "EXISTS (SELECT 1 FROM ticket_approval_steps s WHERE s.ticket_id = t.id AND s.state = 'ACTIVE' AND $1::uuid = ANY(s.assignee_ids))";

/** Who the request is waiting on right now, in words; null when it is finished or not yet submitted. */
export function waitingOn(t: Pick<TicketRow, "status" | "holder" | "requesterName">) {
  if (t.status === "PENDING_DOA_APPROVAL") return t.holder ?? "Nobody set";
  if (t.status === "RETURNED_FOR_DETAILS" || t.status === "DELIVERED_TO_REQUESTER") return t.requesterName;
  if (t.status === "ASSIGNED_TO_PRODUCTION" || t.status === "ORDER_PLACED") return "Procurement Team";
  if (t.status.startsWith("PENDING_")) return OLD_HOLDER[t.status] ?? "Approver";
  return null;
}
const OLD_HOLDER: Record<string, string> = {
  PENDING_L1_APPROVAL: "L1 manager", PENDING_FH_APPROVAL: "Department head", PENDING_FINANCE_APPROVAL: "Finance", PENDING_CFO_APPROVAL: "CFO", PENDING_CDO_APPROVAL: "CDO",
};

export type InboxView = "todo" | "waiting" | "drafts" | "all";

/** SQL conditions; $1 is always the viewer's id. */
export function visibleSql(v: Viewer) {
  if (v.role === "SUPER_ADMIN") return "$1::uuid IS NOT NULL";
  const rules = [
    "t.requester_id = $1", MY_STEP, oldTurn(v),
    "EXISTS (SELECT 1 FROM ticket_approval_steps s WHERE s.ticket_id = t.id AND s.acted_by = $1)",
    "EXISTS (SELECT 1 FROM approval_logs a WHERE a.ticket_id = t.id AND a.user_id = $1)",
    "EXISTS (SELECT 1 FROM comments c WHERE c.ticket_id = t.id AND position('(' || $1::text || ')' in c.body) > 0)",
    // whoever was on the route of a withdrawn request may still open it
    "(t.status::text = 'WITHDRAWN' AND EXISTS (SELECT 1 FROM ticket_approval_steps w WHERE w.ticket_id = t.id AND $1::uuid = ANY(w.assignee_ids)))",
  ];
  if (v.role === "VERTICAL_OWNER") rules.push(teamSql(v));
  if (v.role === "AUDITOR") rules.push("t.status::text <> 'DRAFT'");
  if (v.role === "PRODUCTION") rules.push("t.status::text = 'WITHDRAWN'");
  if (v.role === "PRODUCTION") rules.push("t.status IN ('PENDING_FINANCE_APPROVAL','PENDING_CFO_APPROVAL','PENDING_CDO_APPROVAL','ASSIGNED_TO_PRODUCTION','ORDER_PLACED','DELIVERED_TO_REQUESTER')");
  return `(${rules.join(" OR ")})`;
}

/** What needs this person to act: approvals, orders and deliveries, their own sent-back requests and deliveries to confirm. */
function todoSql(v: Viewer) {
  const parts = [
    `(t.status = 'PENDING_DOA_APPROVAL' AND ${MY_STEP})`, oldTurn(v),
    "(t.requester_id = $1 AND t.status IN ('RETURNED_FOR_DETAILS','DELIVERED_TO_REQUESTER'))",
  ];
  if (v.role === "PRODUCTION") parts.push("t.status IN ('ASSIGNED_TO_PRODUCTION','ORDER_PLACED')");
  return `(${parts.join(" OR ")})`;
}

export function viewSql(view: InboxView, v: Viewer) {
  switch (view) {
    case "todo": return todoSql(v);
    case "waiting": return "(t.requester_id = $1 AND t.status NOT IN ('DRAFT','RETURNED_FOR_DETAILS','DELIVERED_TO_REQUESTER','CONFIRMED_BY_REQUESTER','CLOSED','REJECTED','WITHDRAWN'))";
    case "drafts": return "(t.requester_id = $1 AND t.status = 'DRAFT')";
    case "all": return visibleSql(v);
  }
}

export async function inboxCounts(v: Viewer): Promise<Record<InboxView, number>> {
  const views: InboxView[] = ["todo", "waiting", "drafts", "all"];
  const row = await queryOne<Record<string, number>>(`SELECT ${views.map((k) => `count(*) FILTER (WHERE ${viewSql(k, v)})::int AS "${k}"`).join(", ")} FROM tickets t`, [v.id]);
  return row as Record<InboxView, number>;
}

/** The number on the Inbox link. */
export async function inboxCount(v: Viewer) {
  const row = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM tickets t WHERE ${viewSql("todo", v)}`, [v.id]);
  return row?.n ?? 0;
}

export type ListFilter = { q?: string; mine?: boolean; team?: string; priority?: string; over1L?: boolean; id?: string };

export async function listTickets(v: Viewer, where: string, f: ListFilter = {}, order = "t.updated_at DESC", limit = 300) {
  const args: unknown[] = [v.id];
  const parts = [where];
  const add = (sql: string, value: unknown) => parts.push(sql.replace(/\?/g, `$${args.push(value)}`));
  // every word must be somewhere on the request or its items, in any order
  for (const word of (f.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 8)) {
    add(`(concat_ws(' ', t.title, t.request_id, t.requester_name, t.department, t.description, t.item_name, t.preferred_supplier, to_jsonb(t)->>'order_number') ILIKE ?
       OR EXISTS (SELECT 1 FROM ticket_line_items l WHERE l.ticket_id = t.id
         AND concat_ws(' ', l.component_name, l.preferred_supplier, l.item_description, l.bom_id, l.manufacturer) ILIKE ?))`, `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  }
  if (f.mine) parts.push("t.requester_id = $1");
  if (f.team) add("t.team_name::text = ?", f.team);
  if (f.priority) add("t.priority::text = ?", f.priority);
  // other currencies are only converted on the new route, so an unconverted amount never matches this filter
  if (f.over1L) parts.push("COALESCE(t.amount_inr, CASE WHEN COALESCE(t.cost_currency::text, 'INR') = 'INR' THEN t.estimated_cost END) > 100000");
  if (f.id) add("t.id::text = ?", f.id);
  return query<TicketRow>(`SELECT ${COLS} FROM tickets t WHERE ${parts.join(" AND ")} ORDER BY ${order} LIMIT ${limit}`, args);
}

export type RouteNode = { key: string; label: string; state: "done" | "current" | "next" | "skipped" | "stopped"; note: string; mine?: boolean };
/** Joint steps share one inner list. */
export type Route = { stages: RouteNode[][]; approved: string[]; remarks: string | null; board: boolean; mine: boolean; finance: boolean };

const OLD_STEPS: [string, string][] = [
  ["PENDING_L1_APPROVAL", "L1 manager"], ["PENDING_FH_APPROVAL", "Dept head"], ["PENDING_FINANCE_APPROVAL", "Finance"], ["PENDING_CFO_APPROVAL", "CFO"], ["PENDING_CDO_APPROVAL", "CDO"],
];
const FULFILMENT = ["ASSIGNED_TO_PRODUCTION", "ORDER_PLACED", "DELIVERED_TO_REQUESTER", "CONFIRMED_BY_REQUESTER", "CLOSED"];
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export async function loadRoute(t: { id: string; status: string; flow: number; team: string; days: number; l1Skipped?: boolean }, userId: string): Promise<Route> {
  const waited = t.days < 1 ? "since today" : `${t.days} day${t.days > 1 ? "s" : ""}`;
  const stages: RouteNode[][] = [];
  const approved: string[] = [];
  let remarks: string | null = null;
  let board = false;
  let mine = false;
  let finance = false;
  let fcSeat = false;
  let ownSeat = false;
  let fcOwn = false;

  if (t.flow === 2) {
    const steps = await query<{ role: string; stepKey: string; label: string; kind: string; stepGroup: string | null; state: string; mine: boolean; first: boolean | null; person: string | null; remarks: string | null; actedAt: Date | null }>(
      `SELECT s.role, s.step_key, s.label, s.kind, s.step_group, s.state, s.remarks, s.acted_at,
         (s.state = 'ACTIVE' AND $2::uuid = ANY(s.assignee_ids)) AS mine, (s.assignee_ids[1] = $2::uuid) AS first, COALESCE(a.name, a.email, p.name, p.email) AS person
       FROM ticket_approval_steps s LEFT JOIN users a ON a.id = s.acted_by LEFT JOIN users p ON p.id = s.assignee_ids[1]
       WHERE s.ticket_id = $1 ORDER BY s.seq`,
      [t.id, userId]
    );
    let group: string | null = null;
    for (const s of steps) {
      const note = s.state === "APPROVED" ? [s.person, s.actedAt && day(s.actedAt)].filter(Boolean).join(" · ")
        : s.state === "ACTIVE" ? `${s.mine ? "You" : s.person ?? "No holder set"} · ${waited}`
        : s.state === "SKIPPED" ? "Skipped, requester" : s.state === "COVERED" ? "Covered earlier"
        : s.state === "REJECTED" ? "Rejected" : s.state === "RETURNED" ? "Sent back" : s.person ?? "No holder set";
      const state = ({ APPROVED: "done", COVERED: "done", SKIPPED: "skipped", ACTIVE: "current", REJECTED: "stopped", RETURNED: "stopped" } as const)[s.state as "APPROVED"] ?? "next";
      const node: RouteNode = { key: s.stepKey, label: s.label, state, note, mine: s.mine };
      if (s.stepGroup && s.stepGroup === group) stages[stages.length - 1].push(node);
      else stages.push([node]);
      group = s.stepGroup;
      if (s.state === "APPROVED") approved.push(`${s.label}${s.actedAt ? `, ${day(s.actedAt)}` : ""}`);
      if (s.remarks && (s.state === "REJECTED" || s.state === "RETURNED")) remarks = s.remarks;
      if (s.mine && t.status === "PENDING_DOA_APPROVAL") mine = true;
      if (s.mine && t.status === "PENDING_DOA_APPROVAL") {
        if (s.role === "FC") fcSeat = true;
        if (s.first) ownSeat = true;
        if (s.role === "FC" && s.first) fcOwn = true;
      }
      if (s.mine && s.kind === "BOARD_WAIT") board = true;
    }
  } else {
    const skipped = new Set<string>(skippedStatusesForTeam(t.team));
    if (t.l1Skipped) skipped.add("PENDING_L1_APPROVAL");
    const shown = OLD_STEPS.filter(([key]) => !skipped.has(key));
    const at = shown.findIndex(([key]) => key === t.status);
    const past = FULFILMENT.includes(t.status);
    shown.forEach(([key, label], i) => {
      const state = past || (at >= 0 && i < at) ? "done" : i === at ? "current" : "next";
      stages.push([{ key, label, state, note: state === "done" ? "Approved" : state === "current" ? `Waiting · ${waited}` : "" }]);
      if (state === "done") approved.push(label);
    });
  }

  // after approval, the same three stages for every request
  const f = FULFILMENT.indexOf(t.status);
  (["Production", "Order", "Delivery"] as const).forEach((label, i) => {
    const state = f > i || f >= 3 ? "done" : f === i ? "current" : "next";
    stages.push([{ key: label, label, state, note: state === "current" ? ["To be ordered", "Ordered", "Waiting for receipt"][i] : "" }]);
  });
  // an approval fills the person's own seat first; standing in for Finance counts only when they have no seat of their own
  finance = fcOwn || (fcSeat && !ownSeat);
  return { stages, approved, remarks, board, mine, finance };
}

export type LineItem = { name: string; description: string | null; supplier: string | null; bomId: string | null; quantity: number | null; price: number | null };
export type Activity = { id: string; who: string; action: string; remarks: string | null; at: Date };
export type FileRow = { id: string; originalName: string; sizeBytes: number; mimeType: string | null; uploader: string | null; createdAt: Date };

export async function loadExtras(ticketId: string) {
  const [lines, single, activity, files] = await Promise.all([
    query<LineItem>(
      `SELECT component_name AS name, item_description AS description, preferred_supplier AS supplier, bom_id, quantity, cost_per_item::float8 AS price
       FROM ticket_line_items WHERE ticket_id = $1 ORDER BY sort_order`, [ticketId]),
    queryOne<LineItem>(
      `SELECT COALESCE(NULLIF(item_name, ''), NULLIF(component_description, ''), title) AS name, NULL AS description, preferred_supplier AS supplier, bom_id, quantity,
         (estimated_cost / NULLIF(COALESCE(quantity, 1), 0))::float8 AS price FROM tickets WHERE id = $1`, [ticketId]),
    query<Activity>(
      `SELECT a.id, COALESCE(u.name, a.user_email) AS who, a.action, a.remarks, a.created_at AS at
       FROM approval_logs a LEFT JOIN users u ON u.id = a.user_id WHERE a.ticket_id = $1 ORDER BY a.created_at DESC`, [ticketId]),
    query<FileRow>(
      `SELECT f.id, f.original_name, f.size_bytes::int, f.mime_type, COALESCE(u.name, u.email) AS uploader, f.created_at
       FROM ticket_attachments f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.ticket_id = $1 ORDER BY f.created_at`, [ticketId]),
  ]);
  return { items: lines.length > 0 ? lines : single ? [single] : [], activity, files };
}

const ACTION_TEXT: Record<string, string> = {
  submit: "submitted the request", submitted: "submitted the request", approved: "approved", rejected: "rejected the request", returned: "sent it back for details",
  resubmitted: "corrected and resubmitted", reassigned: "changed who approves", reraised: "raised it again", l1_skipped: "submitted, L1 skipped", order_placed: "placed the order",
  mark_delivered: "marked it delivered", confirm_receipt: "confirmed receipt",
  withdrawn: "withdrew the request", reminded: "sent a reminder", order_over_amount: "recorded an order above the approved amount", budget_changed: "changed the budget status",
  delivery_problem: "reported a delivery problem", auto_closed: "closed it, with no reply for a week", file_added: "added a file", file_removed: "removed a file",
};
export const actionText = (action: string) => ACTION_TEXT[action] ?? action.replace(/_/g, " ");
