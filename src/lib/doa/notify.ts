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
  const text = [mail.intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", `Open request: ${url}`].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#EDEEF2;font-family:Arial,Helvetica,sans-serif;color:#050404;">
<table role="presentation" width="100%" width="600" align="center" style="width:100%;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #D5D8E0;border-radius:6px;" cellpadding="0" cellspacing="0">
<tr><td style="padding:20px 24px 0;"><img src="${escape(appBaseUrl())}/brand/qnu-logo.png" width="120" alt="QNu" style="display:block;border:0;"></td></tr>
<tr><td style="padding:12px 24px 0;"><h1 style="margin:0;font-size:20px;">${escape(mail.heading)}</h1><p style="margin:10px 0 0;font-size:14px;color:#566074;line-height:1.5;">${escape(mail.intro)}</p></td></tr>
<tr><td style="padding:16px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows.map(([k, v]) => `<tr><td style="padding:8px 0;border-top:1px solid #EDEEF2;font-size:14px;color:#566074;width:30%;">${escape(k)}</td><td style="padding:8px 0;border-top:1px solid #EDEEF2;font-size:14px;">${escape(v)}</td></tr>`).join("")}
</table></td></tr>
<tr><td style="padding:0 24px 24px;"><a href="${escape(url)}" style="display:inline-block;padding:13px 20px;border-radius:6px;background:#F76641;color:#050404;font-weight:bold;font-size:14px;text-decoration:none;">Review request</a></td></tr>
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

/** Tell whoever needs to know where the request now stands. `progress` also keeps the requester posted after an approval. */
export async function notifyFlow(ticketId: string, progress = false) {
  try {
    const t = await queryOne<Summary>(
      `SELECT t.id, t.request_id, t.title, t.requester_name, u.email AS requester_email, t.amount_inr::float8 AS amount_inr,
         t.status, t.rejection_remarks AS remarks, t.budget_type AS budget, to_char(t.need_by_date, 'DD Mon YYYY') AS need_by,
         (SELECT h.label FROM doa_expense_heads h WHERE h.code = t.expense_head) AS expense_head,
         (SELECT string_agg(l.component_name || ' × ' || l.quantity, ', ' ORDER BY l.sort_order) FROM ticket_line_items l WHERE l.ticket_id = t.id) AS items,
         (SELECT string_agg(s.label || CASE s.state WHEN 'APPROVED' THEN ' ✓' WHEN 'ACTIVE' THEN ' (now)' ELSE '' END, ' → ' ORDER BY s.seq)
            FROM ticket_approval_steps s WHERE s.ticket_id = t.id AND s.state NOT IN ('SKIPPED','COVERED')) AS route
       FROM tickets t JOIN users u ON u.id = t.requester_id WHERE t.id = $1`,
      [ticketId]
    );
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
        const board = step.kind === "BOARD_WAIT";
        await send(t, {
          to,
          subject: board ? "Board resolution needed" : "Approval needed",
          heading: board ? "Upload the Board resolution" : "Your approval is needed",
          intro: board ? "Attach the Board resolution to this request, then confirm it." : "A procurement request is waiting for your decision.",
        });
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
