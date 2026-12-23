import Link from "next/link";
import { query, queryOne } from "@/lib/db";
import type { SplitFlag } from "@/lib/doa/split";
import { DecisionButtons } from "./DecisionButtons";

const STATE_LABEL: Record<string, string> = {
  WAITING: "Not started", ACTIVE: "Waiting", APPROVED: "Approved", SKIPPED: "Skipped (requester)",
  COVERED: "Covered by an earlier approval", REJECTED: "Rejected", RETURNED: "Sent back",
};

/** The approval route of a request on the DoA flow, and the decision buttons for whoever's turn it is. */
export async function DoaPanel({ ticketId, userId }: { ticketId: string; userId: string }) {
  const ticket = await queryOne<{ status: string; requesterId: string; remarks: string | null; split: SplitFlag | null; amountInr: number | null; head: string | null; budget: string | null; needBy: string | null }>(
    `SELECT status, requester_id, rejection_remarks AS remarks, doa_snapshot->'split' AS split, amount_inr::float8 AS amount_inr, budget_type AS budget,
       to_char(need_by_date, 'DD Mon YYYY') AS need_by, (SELECT label FROM doa_expense_heads h WHERE h.code = tickets.expense_head) AS head
     FROM tickets WHERE id = $1`,
    [ticketId]
  );
  if (!ticket) return null;
  const steps = await query<{ stepKey: string; label: string; kind: string; stepGroup: string | null; state: string; mine: boolean; person: string | null; remarks: string | null; actedAt: Date | null }>(
    `SELECT s.step_key, s.label, s.kind, s.step_group, s.state, s.remarks, s.acted_at,
       (s.state = 'ACTIVE' AND $2::uuid = ANY(s.assignee_ids)) AS mine,
       COALESCE(a.name, a.email, p.name, p.email) AS person
     FROM ticket_approval_steps s
     LEFT JOIN users a ON a.id = s.acted_by
     LEFT JOIN users p ON p.id = s.assignee_ids[1]
     WHERE s.ticket_id = $1 ORDER BY s.seq`,
    [ticketId, userId]
  );
  const mine = steps.filter((s) => s.mine);
  const canEdit = ticket.requesterId === userId && (ticket.status === "RETURNED_FOR_DETAILS" || ticket.status === "DRAFT");

  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <h2 className="text-base font-semibold">Approval route</h2>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {[
          ["Amount", ticket.amountInr == null ? "Not set" : `₹${Math.round(ticket.amountInr).toLocaleString("en-IN")}`],
          ["Expense head", ticket.head ?? "Not set"],
          ["Budget", ticket.budget === "UNBUDGETED" ? "Unbudgeted" : "Budgeted"],
          ["Need by", ticket.needBy ?? "Not set"],
        ].map(([k, v]) => (
          <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold">{v}</dd></div>
        ))}
      </dl>
      {ticket.split && (
        <div className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
          Possible split purchase: with {ticket.split.requests.map((r, i) => (
            <span key={r.id}>{i > 0 ? ", " : ""}<Link className="underline" href={`/requests/${r.id}`}>{r.requestId ?? "another request"}</Link></span>
          ))} this comes to ₹{Math.round(ticket.split.combinedInr).toLocaleString("en-IN")}, above the {ticket.split.limitLabel} limit.
        </div>
      )}
      {ticket.remarks && <p className="text-sm">Remarks: {ticket.remarks}</p>}
      <ol className="space-y-2">
        {steps.map((s) => (
          <li key={s.stepKey} aria-current={s.state === "ACTIVE" ? "step" : undefined} className="flex flex-wrap justify-between gap-2 border-b border-slate-200 pb-2 text-sm dark:border-slate-700">
            <span className={s.state === "ACTIVE" ? "font-semibold" : ""}>{s.label}{s.stepGroup ? " (together)" : ""}{s.person ? ` · ${s.person}` : ""}</span>
            <span className="text-slate-500"><span aria-hidden="true">{s.state === "APPROVED" ? "✓ " : s.state === "ACTIVE" ? "● " : s.state === "REJECTED" ? "✕ " : s.state === "RETURNED" ? "↩ " : "○ "}</span>{STATE_LABEL[s.state] ?? s.state}{s.actedAt ? ` · ${s.actedAt.toLocaleDateString("en-IN")}` : ""}</span>
            {s.remarks && <span className="w-full text-xs text-slate-500">{s.remarks}</span>}
          </li>
        ))}
      </ol>
      {canEdit && <Link className="btn-primary inline-block" href={`/requests/${ticketId}/edit`}>{ticket.status === "DRAFT" ? "Finish and submit" : "Correct and resubmit"}</Link>}
      {mine.length > 0 && ticket.status === "PENDING_DOA_APPROVAL" && <DecisionButtons ticketId={ticketId} board={mine.some((s) => s.kind === "BOARD_WAIT")} />}
    </section>
  );
}
