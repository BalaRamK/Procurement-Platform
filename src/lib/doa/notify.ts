/**
 * Step emails for the DoA route: who must act now, and what happened to the requester. Sent after the change is saved;
 * a mail failure is logged and never undoes an approval. The environment's email safe mode applies (see app-env.ts).
 */
import { appBaseUrl } from "@/lib/app-url";
import { query, queryOne } from "@/lib/db";
import { sendPlatformEmail } from "@/lib/email";
import { getProductionEmails } from "@/lib/assignees";
import { awayUserIds } from "./absence";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

type Mail = { to: string[]; subject: string; heading: string; intro: string; remarks?: string | null };

type Summary = {
  id: string; requestId: string | null; title: string; requesterName: string; requesterEmail: string;
  amountInr: number | null; status: string; remarks: string | null;
  expenseHead?: string | null; budget?: string | null; needBy?: string | null; items?: string | null; route?: string | null;
};

export function renderStepEmail(t: Pick<Summary, "id" | "requestId" | "title" | "requesterName" | "amountInr" | "expenseHead" | "budget" | "needBy" | "items" | "route">, mail: Omit<Mail, "to" | "subject">) {
  const url = `${appBaseUrl()}/requests/${t.id}`;
  const rows: [string, string][] = [
    ["Request", `${t.requestId ?? ""} ${t.title}`.trim()],
    ["Requester", t.requesterName],
    ["Amount", t.amountInr == null ? "Not available" : rupees(t.amountInr)],
  ];
  if (t.expenseHead) rows.push(["Expense head", t.expenseHead]);
  if (t.budget) rows.push(["Budget", t.budget === "UNBUDGETED" ? "Unbudgeted" : "Budgeted"]);
  if (t.items) rows.push(["Items", t.items]);
  if (t.needBy) rows.push(["Need by", t.needBy]);
  if (t.route) rows.push(["Route", t.route]);
  if (mail.remarks) rows.push(["Remarks", mail.remarks]);
  return layout(mail.heading, mail.intro, rows, url, "Review request", "Open request");
}

function layout(heading: string, intro: string, rows: [string, string][], url: string, button: string, textLink: string) {
  const text = [intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", `${textLink}: ${url}`].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#EDEEF2;font-family:Arial,Helvetica,sans-serif;color:#050404;">
<table role="presentation" width="100%" width="600" align="center" style="width:100%;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #D5D8E0;border-radius:6px;" cellpadding="0" cellspacing="0">
<tr><td style="padding:20px 24px 0;"><img src="${escape(appBaseUrl())}/brand/qnu-logo.png" width="120" alt="QNu" style="display:block;border:0;"></td></tr>
<tr><td style="padding:12px 24px 0;"><h1 style="margin:0;font-size:20px;">${escape(heading)}</h1><p style="margin:10px 0 0;font-size:14px;color:#566074;line-height:1.5;">${escape(intro)}</p></td></tr>
<tr><td style="padding:16px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows.map(([k, v]) => `<tr><td style="padding:8px 0;border-top:1px solid #EDEEF2;font-size:14px;color:#566074;width:30%;">${escape(k)}</td><td style="padding:8px 0;border-top:1px solid #EDEEF2;font-size:14px;">${escape(v)}</td></tr>`).join("")}
</table></td></tr>
<tr><td style="padding:0 24px 24px;"><a href="${escape(url)}" style="display:inline-block;padding:13px 20px;border-radius:6px;background:#F76641;color:#050404;font-weight:bold;font-size:14px;text-decoration:none;">${escape(button)}</a></td></tr>
</table></body></html>`;
  return { text, html };
}

async function send(t: Summary, mail: Mail) {
  if (mail.to.length === 0) return;
  const { text, html } = renderStepEmail(t, mail);
  await sendPlatformEmail({ to: mail.to, subject: `Procurement · ${mail.subject} · ${t.requestId ?? ""}${t.amountInr == null ? "" : ` · ${rupees(t.amountInr)}`} · ${t.title}`, text, html });
}

async function emails(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await query<{ email: string }>("SELECT email FROM users WHERE id = ANY($1::uuid[]) AND status = true", [ids]);
  return rows.map((r) => r.email);
}

const summary = (ticketId: string) =>
  queryOne<Summary>(
      `SELECT t.id, t.request_id, t.title, t.requester_name, u.email AS requester_email, t.amount_inr::float8 AS amount_inr,
         t.status, t.rejection_remarks AS remarks, t.budget_type AS budget, to_char(t.need_by_date, 'DD Mon YYYY') AS need_by,
         (SELECT h.label FROM doa_expense_heads h WHERE h.code = t.expense_head) AS expense_head,
         (SELECT string_agg(l.component_name || ' × ' || l.quantity, ', ' ORDER BY l.sort_order) FROM ticket_line_items l WHERE l.ticket_id = t.id) AS items,
         (SELECT string_agg(s.label || CASE s.state WHEN 'APPROVED' THEN ' ✓' WHEN 'ACTIVE' THEN ' (now)' ELSE '' END, ' → ' ORDER BY s.seq)
            FROM ticket_approval_steps s WHERE s.ticket_id = t.id AND s.state NOT IN ('SKIPPED','COVERED')) AS route
       FROM tickets t JOIN users u ON u.id = t.requester_id WHERE t.id = $1`,
      [ticketId]
  );

/**
 * What to tell an approver whose step is open. After a correction, someone who has already seen the request is told that
 * it changed, rather than getting the same email as the first time.
 */
async function ask(ticketId: string, assigneeIds: string[], board: boolean) {
  if (board) return { subject: "Board resolution needed", heading: "Upload the Board resolution", intro: "Attach the Board resolution to this request, then confirm it." };
  const seen = await queryOne<{ action: string; remarks: string | null }>(
    `SELECT a.action, a.remarks FROM approval_logs a
     WHERE a.ticket_id = $1 AND a.user_id = ANY($2::uuid[]) AND a.action IN ('approved','returned')
       AND a.created_at < (SELECT max(created_at) FROM approval_logs WHERE ticket_id = $1 AND action IN ('resubmitted','order_over_amount'))
       AND NOT EXISTS (SELECT 1 FROM approval_logs b WHERE b.ticket_id = $1 AND b.user_id = a.user_id AND b.action = 'approved'
             AND b.created_at > (SELECT max(created_at) FROM approval_logs WHERE ticket_id = $1 AND action IN ('resubmitted','order_over_amount')))
     ORDER BY a.created_at DESC LIMIT 1`,
    [ticketId, assigneeIds]
  );
  if (seen?.action === "returned") {
    return { subject: "Corrected", heading: "Corrected and back with you", intro: "You sent this request back. The requester has corrected it and it needs your decision.", remarks: seen.remarks ? `You asked: ${seen.remarks}` : null };
  }
  if (seen) return { subject: "Details changed", heading: "Details changed, please approve again", intro: "You approved this request before. Its details have changed since, so it needs your approval again." };
  return { subject: "Approval needed", heading: "Your approval is needed", intro: "A procurement request is waiting for your decision." };
}

/** Tell the new approver after an administrator reassigns a step. */
export async function notifyReassigned(ticketId: string, userId: string) {
  try {
    const t = await summary(ticketId);
    if (!t) return;
    await send(t, { to: await emails([userId]), subject: "Approval needed", heading: "An approval was assigned to you", intro: "An administrator assigned this request to you for a decision." });
  } catch (e) {
    console.error("[DoA email]", e);
  }
}

/** Tell the alternates when an approver's away dates start. Each absence is announced once. */
export async function sendDueAwayNotices() {
  try {
    const due = await query<{ userId: string; name: string; fromDate: string; toDate: string }>(
      `UPDATE doa_absences a SET notified_at = now() FROM users u
       WHERE u.id = a.user_id AND a.notified_at IS NULL AND current_date BETWEEN a.from_date AND a.to_date
       RETURNING a.user_id, COALESCE(u.name, u.email) AS name, to_char(a.from_date, 'DD Mon YYYY') AS from_date, to_char(a.to_date, 'DD Mon YYYY') AS to_date`
    );
    for (const absence of due) await tellAlternates(absence);
  } catch (e) {
    console.error("[DoA away email]", e);
  }
}

async function tellAlternates(absence: { userId: string; name: string; fromDate: string; toDate: string }) {
  // each alternate of the positions this person mainly holds, with the positions and waiting requests they cover
  const alternates = await query<{ email: string; positions: string; waiting: number }>(
    `SELECT u.email, string_agg(DISTINCT p.label, ', ') AS positions,
       (SELECT count(DISTINCT s.ticket_id)::int FROM ticket_approval_steps s JOIN tickets t ON t.id = s.ticket_id
         WHERE s.state = 'ACTIVE' AND t.status = 'PENDING_DOA_APPROVAL' AND s.assignee_ids[1] = $1 AND u.id = ANY(s.assignee_ids)) AS waiting
     FROM doa_position_holders mine
     JOIN doa_position_holders other ON other.position_code = mine.position_code AND other.is_alternate AND other.active
       AND other.scope_value IS NOT DISTINCT FROM mine.scope_value AND other.user_id <> mine.user_id
     JOIN doa_positions p ON p.code = mine.position_code
     JOIN users u ON u.id = other.user_id AND u.status = true
     WHERE mine.user_id = $1 AND mine.active AND NOT mine.is_alternate
     GROUP BY u.id, u.email`,
    [absence.userId]
  );
  for (const a of alternates) {
    const { text, html } = layout(
      `${absence.name} is away`,
      `You are the alternate, so you can approve in their place until ${absence.toDate}.`,
      [["Away", `${absence.fromDate} to ${absence.toDate}`], ["You cover", a.positions], ["Waiting now", a.waiting === 0 ? "Nothing" : `${a.waiting} request${a.waiting > 1 ? "s" : ""}`]],
      `${appBaseUrl()}/inbox`,
      "Open your inbox",
      "Open your inbox"
    );
    await sendPlatformEmail({ to: [a.email], subject: `Procurement · You are covering for ${absence.name} until ${absence.toDate}`, text, html });
  }
}

/** Tell whoever needs to know where the request now stands. `progress` also keeps the requester posted after an approval. */
export async function notifyFlow(ticketId: string, progress = false) {
  try {
    const t = await summary(ticketId);
    if (!t) return;
    if (t.status === "PENDING_DOA_APPROVAL") {
      const steps = await query<{ assigneeIds: string[]; kind: string }>(
        "SELECT assignee_ids::text[] AS assignee_ids, kind FROM ticket_approval_steps WHERE ticket_id = $1 AND state = 'ACTIVE'",
        [ticketId]
      );
      for (const step of steps) {
        const away = await awayUserIds(step.assigneeIds.slice(0, 1));
        let to = await emails(away.length > 0 ? step.assigneeIds : step.assigneeIds.slice(0, 1));
        // the main holder cannot be reached (disabled): tell the alternates
        if (to.length === 0) to = await emails(step.assigneeIds);
        await send(t, { to, ...(await ask(ticketId, step.assigneeIds, step.kind === "BOARD_WAIT")) });
      }
      if (progress) await send(t, { to: [t.requesterEmail], subject: "Progress", heading: "Your request moved forward", intro: "An approval was recorded. The route below shows where it is now." });
    } else if (t.status === "RETURNED_FOR_DETAILS") {
      await send(t, { to: [t.requesterEmail], subject: "Details needed", heading: "Please correct your request", intro: "An approver sent your request back. Edit it and submit it again.", remarks: t.remarks });
    } else if (t.status === "REJECTED") {
      await send(t, { to: [t.requesterEmail], subject: "Rejected", heading: "Your request was rejected", intro: "This request is closed and cannot be re-submitted. Raise a new one if it is still needed.", remarks: t.remarks });
    } else if (t.status === "ASSIGNED_TO_PRODUCTION") {
      await send(t, { to: [t.requesterEmail], subject: "Approved", heading: "Your request is approved", intro: "All approvals are complete. It is now with Production." });
      await send(t, { to: await getProductionEmails(), subject: "Assigned to Production", heading: "A request is ready for Production", intro: "All approvals are complete." });
    }
  } catch (e) {
    console.error("[DoA email]", e);
  }
}

async function activeApprovers(ticketId: string) {
  const steps = await query<{ assigneeIds: string[] }>(
    "SELECT assignee_ids::text[] AS assignee_ids FROM ticket_approval_steps WHERE ticket_id = $1 AND state = 'ACTIVE'", [ticketId]);
  const ids: string[] = [];
  for (const step of steps) {
    const away = await awayUserIds(step.assigneeIds.slice(0, 1));
    ids.push(...(away.length > 0 ? step.assigneeIds : step.assigneeIds.slice(0, 1)));
  }
  return emails(ids);
}

/** Whoever the request is waiting on now, and what they are asked to do. Nothing for a finished request. */
async function waitingOn(t: Summary): Promise<Omit<Mail, "subject"> | null> {
  if (t.status === "PENDING_DOA_APPROVAL") return { to: await activeApprovers(t.id), heading: "Still waiting for your decision", intro: "This request has not been decided yet." };
  if (t.status === "RETURNED_FOR_DETAILS") return { to: [t.requesterEmail], heading: "Your request is waiting for a correction", intro: "It was sent back to you and has not been resubmitted.", remarks: t.remarks };
  if (t.status === "ASSIGNED_TO_PRODUCTION") return { to: await getProductionEmails(), heading: "Still to be ordered", intro: "This request is approved and the order has not been recorded." };
  if (t.status === "ORDER_PLACED") return { to: await getProductionEmails(), heading: "Delivery is due", intro: "The expected delivery date has passed. Mark it delivered, or follow up with the supplier." };
  if (t.status === "DELIVERED_TO_REQUESTER") return { to: [t.requesterEmail], heading: "Did you receive it?", intro: "Confirm that it arrived, or report what is missing or damaged." };
  return null;
}

async function safely(work: () => Promise<void>) {
  try {
    await work();
  } catch (e) {
    console.error("[DoA email]", e);
  }
}

export function notifyReminder(ticketId: string) {
  return safely(async () => {
    const t = await summary(ticketId);
    const mail = t && (await waitingOn(t));
    if (t && mail) await send(t, { ...mail, subject: "Reminder" });
  });
}

export function notifyWithdrawn(ticketId: string, reason: string, userIds: string[], buyers: boolean) {
  return safely(async () => {
    const t = await summary(ticketId);
    if (!t) return;
    const to = [t.requesterEmail, ...(await emails(userIds)), ...(buyers ? await getProductionEmails() : [])];
    await send(t, { to: Array.from(new Set(to)), subject: "Withdrawn", heading: "A request was withdrawn", intro: "Nothing more needs to be done on it.", remarks: reason });
  });
}

export function notifyDeliveryProblem(ticketId: string, note: string) {
  return safely(async () => {
    const t = await summary(ticketId);
    if (t) await send(t, { to: await getProductionEmails(), subject: "Delivery problem", heading: "Something is missing or damaged", intro: "The requester reported a problem with the delivery.", remarks: note });
  });
}

export function notifyOrderReapproval(ticketId: string) {
  return safely(async () => {
    const t = await summary(ticketId);
    if (t) await send(t, { to: [t.requesterEmail], subject: "Needs approval again", heading: "The order costs more than was approved", intro: "It has gone back to the approvers before the order can be placed." });
  });
}

/** A comment reaches the other side: the requester's to whoever it is waiting on, anyone else's to the requester. */
export function notifyComment(ticketId: string, authorId: string, comment: string, alreadyTold: string[]) {
  return safely(async () => {
    const t = await summary(ticketId);
    const author = await queryOne<{ name: string; email: string }>("SELECT COALESCE(name, email) AS name, email FROM users WHERE id = $1", [authorId]);
    if (!t || !author || t.status === "DRAFT") return;
    const fromRequester = author.email.toLowerCase() === t.requesterEmail.toLowerCase();
    const waiting = fromRequester ? await waitingOn(t) : null;
    const skip = new Set([author.email, ...alreadyTold].map((e) => e.toLowerCase()));
    const to = (fromRequester ? waiting?.to ?? [] : [t.requesterEmail]).filter((e) => !skip.has(e.toLowerCase()));
    await send(t, { to, subject: "Comment", heading: `${author.name} commented`, intro: "Reply on the request page.", remarks: comment });
  });
}
