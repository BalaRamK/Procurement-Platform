import { withBase } from "@/lib/base-path";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { doaEnabled } from "@/lib/doa/enabled";
import { canAccessTicket } from "@/lib/ticket-access";
import { actionText, loadExtras } from "@/lib/doa/views";
import { PrintButton } from "@/components/doa/PrintButton";
import { dateTime, money, words } from "@/components/doa/ui";
import { ItemsTable } from "@/components/requests/ItemsTable";
import { plainStatus } from "@/lib/constants";
import type { TeamName, TicketStatus, UserRole } from "@/types/db";

export const dynamic = "force-dynamic";

/** A request's approvals and history on one page, for printing or saving as a PDF when someone asks who approved it. */
export default async function ApprovalRecordPage({ params }: { params: Promise<{ id: string }> }) {
  if (!doaEnabled()) notFound();
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/auth/signin");
  const { id } = await params;
  const t = await queryOne<{
    requestId: string | null; title: string; requesterName: string; requesterId: string; teamName: TeamName; status: TicketStatus; project: string;
    amount: number | null; currency: string | null; createdAt: Date; head: string | null; budget: string | null; reason: string | null;
    orderSupplier: string | null; orderNumber: string | null; orderAmount: number | null;
  }>(
    `SELECT request_id, title, requester_name, requester_id, team_name, status, department AS project, estimated_cost::float8 AS amount, cost_currency AS currency,
       created_at, (SELECT label FROM doa_expense_heads h WHERE h.code = t.expense_head) AS head, budget_type AS budget, description AS reason,
       order_supplier, order_number, order_amount::float8 AS order_amount
     FROM tickets t WHERE id::text = $1`,
    [id]
  );
  if (!t) notFound();
  if (!(await canAccessTicket((session.user.roles ?? []) as UserRole[], (session.user.team ?? null) as TeamName | null, t, id, session.user.id))) {
    redirect("/dashboard?notice=no-access");
  }
  const [steps, extras] = await Promise.all([
    query<{ label: string; state: string; person: string | null; actedAt: Date | null; remarks: string | null }>(
      `SELECT s.label, s.state, COALESCE(a.name, a.email, p.name, p.email) AS person, s.acted_at, s.remarks
       FROM ticket_approval_steps s LEFT JOIN users a ON a.id = s.acted_by LEFT JOIN users p ON p.id = s.assignee_ids[1]
       WHERE s.ticket_id::text = $1 ORDER BY s.seq`, [id]),
    loadExtras(id),
  ]);
  const currency = t.currency ?? "INR";
  const STATE: Record<string, string> = { APPROVED: "Approved", WAITING: "Not yet asked", ACTIVE: "Waiting", SKIPPED: "Skipped (the requester holds it)", COVERED: "Covered by an earlier approval", REJECTED: "Rejected", RETURNED: "Sent back" };
  const facts: [string, string][] = [
    ["Request", t.requestId ?? "Draft"], ["Status", plainStatus(t.status)], ["Requester", t.requesterName], ["Team", words(t.teamName)],
    ["Department or project", t.project], ["Amount", money(t.amount, currency)], ["Raised", dateTime(t.createdAt)],
    ...(t.head ? ([["Expense head", t.head], ["Budget", words(t.budget)]] as [string, string][]) : []),
    ...(t.orderNumber ? ([["Order", `${t.orderNumber} with ${t.orderSupplier}, ${money(t.orderAmount, currency)}`]] as [string, string][]) : []),
  ];
  const events = [...extras.activity].reverse();

  return (
    <div className="mx-auto max-w-3xl space-y-5 bg-white p-6 text-[13.5px] print:max-w-none print:p-0">
      <div className="flex items-center justify-between gap-4 print:hidden"><Link className="q-link" href={`/requests/${id}`}>Back to the request</Link><PrintButton /></div>
      <header className="block border-b border-[#050404] pb-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={withBase("/brand/qnu-mark.png")} alt="QNu" width={546} height={128} className="h-[22px] w-auto" /><p className="mt-2 font-semibold">Approval record</p><h1 className="!text-[22px]">{t.title}</h1></header>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">{facts.map(([k, v]) => <div key={k}><dt className="text-xs text-[#566074]">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>
      {t.reason && <section><h2 className="!text-[15px]">Why it is needed</h2><p className="whitespace-pre-line">{t.reason}</p></section>}
      <section><h2 className="mb-1 !text-[15px]">Items</h2><ItemsTable items={extras.items} currency={currency} total={t.amount} /></section>
      {steps.length > 0 && (
        <section>
          <h2 className="mb-1 !text-[15px]">Approvals</h2>
          <table className="w-full">
            <thead><tr className="border-b border-[#DCDFE6] text-left"><th scope="col" className="px-2">Step</th><th scope="col" className="px-2">Person</th><th scope="col" className="px-2">Decision</th><th scope="col" className="px-2">When</th></tr></thead>
            <tbody>
              {steps.map((s, i) => (
                <tr key={i} className="border-b border-[#ECEEF2] align-top"><th scope="row" className="px-2 py-1.5 text-left font-medium">{s.label}</th><td className="px-2 py-1.5">{s.person ?? ""}</td><td className="px-2 py-1.5">{STATE[s.state] ?? s.state}{s.remarks ? `: ${s.remarks}` : ""}</td><td className="px-2 py-1.5">{s.actedAt ? dateTime(s.actedAt) : ""}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section>
        <h2 className="mb-1 !text-[15px]">History</h2>
        <ul>{events.map((e) => <li key={e.id} className="border-b border-[#ECEEF2] py-1.5"><span className="text-[#566074]">{dateTime(e.at)}</span> · <span className="font-medium">{e.who}</span> {actionText(e.action)}{e.remarks ? `: ${e.remarks}` : ""}</li>)}</ul>
      </section>
      {extras.files.length > 0 && <section><h2 className="mb-1 !text-[15px]">Files</h2><p>{extras.files.map((f) => f.originalName).join(", ")}</p></section>}
    </div>
  );
}
