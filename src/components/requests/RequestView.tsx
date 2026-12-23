import Link from "next/link";
import { notFound } from "next/navigation";
import { query, queryOne } from "@/lib/db";
import { withBase } from "@/lib/base-path";
import { actionText, listTickets, loadExtras, loadRoute, type LineItem } from "@/lib/doa/views";
import type { SplitFlag } from "@/lib/doa/split";
import { DecisionButtons } from "@/components/doa/DecisionButtons";
import { ReassignStep } from "@/components/doa/ReassignStep";
import { RouteStrip } from "@/components/doa/RouteStrip";
import { Tabs } from "@/components/doa/Tabs";
import { Icon, longDate, money, shortStep, words } from "@/components/doa/ui";
import { SplitWarning } from "@/components/inbox/InboxDetail";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { AttachmentList } from "./AttachmentList";
import { TicketComments } from "./TicketComments";

type Props = {
  ticketId: string; userId: string; isAdmin: boolean; l1Skipped: boolean; canUpload: boolean; canDeleteFiles: boolean; facts: [string, string][];
  rejection: { by: string | null; stage: string | null; remarks: string } | null; quote: string | null; actions: React.ReactNode; actionsAreUrgent: boolean;
};

function Items({ items, currency, full }: { items: LineItem[]; currency: string; full?: boolean }) {
  const cols = full ? "minmax(200px,2fr) minmax(160px,2fr) 60px 110px 120px" : "minmax(200px,1fr) 60px 110px 120px";
  return (
    <section className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="block min-w-[520px] text-[13.5px]">
          <caption className="sr-only">Items</caption>
          <thead className="block border-b border-[#DCDFE6]">
            <tr className="grid gap-4 bg-[#F7F8FA] px-5" style={{ gridTemplateColumns: cols }}>
              <th scope="col" className="text-left">Item</th>{full && <th scope="col" className="text-left">Description</th>}<th scope="col" className="text-right">Qty</th><th scope="col" className="text-right">Unit price</th><th scope="col" className="text-right">Total</th>
            </tr>
          </thead>
          <tbody className="block">
            {items.map((it, i) => (
              <tr key={i} className="grid min-h-[52px] items-center gap-4 border-b border-[#DCDFE6] px-5 py-2 last:border-b-0" style={{ gridTemplateColumns: cols }}>
                <td className="min-w-0"><span className="block font-medium">{it.name}</span>{(it.supplier || it.bomId) && <span className="block text-[12.5px] text-[#566074]">{it.supplier}{it.supplier && it.bomId ? " · " : ""}{it.bomId && <span className="font-mono text-xs">{it.bomId}</span>}</span>}</td>
                {full && <td className="min-w-0 break-words text-[#566074]">{it.description}</td>}
                <td className="text-right tabular-nums">{it.quantity ?? 1}</td>
                <td className="text-right tabular-nums">{it.price == null ? "" : money(it.price, currency)}</td>
                <td className="text-right font-medium tabular-nums">{it.price == null ? "" : money(it.price * (it.quantity ?? 1), currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** One request in the new design. The page has already checked that this person may see it. */
export async function RequestView({ ticketId, userId, isAdmin, l1Skipped, canUpload, canDeleteFiles, facts, rejection, quote, actions, actionsAreUrgent }: Props) {
  // access was decided by the page, so this only loads the row
  const [t] = await listTickets({ id: userId, role: "SUPER_ADMIN", team: null }, "$1::uuid IS NOT NULL", { id: ticketId }, undefined, 1);
  if (!t) notFound();
  const [route, extras, more] = await Promise.all([
    loadRoute({ ...t, l1Skipped }, userId),
    loadExtras(ticketId),
    queryOne<{ head: string | null; budget: string | null; legal: boolean; split: SplitFlag | null; createdAt: Date }>(
      "SELECT (SELECT label FROM doa_expense_heads h WHERE h.code = t.expense_head) AS head, budget_type AS budget, legal_documents AS legal, doa_snapshot->'split' AS split, created_at FROM tickets t WHERE id = $1", [ticketId]),
  ]);
  const canEdit = t.requesterId === userId && t.flow === 2 && (t.status === "DRAFT" || t.status === "RETURNED_FOR_DETAILS");
  const allFacts: [string, string][] = [
    ["Requester", t.requesterName], ["Team", words(t.team)], ["Project", t.project], ["Priority", words(t.priority)], ["Need by", t.needBy ?? "Not set"],
    ...(t.flow === 2 ? ([["Expense head", more?.head ?? "Not set"], ["Budget", more?.budget ? words(more.budget) : "Not set"], ["Legal documents", more?.legal ? "Yes" : "No"]] as [string, string][]) : []),
    ...facts,
  ];
  // an administrator may move an undecided step to someone else, but never on their own request
  const reassignable = isAdmin && t.status === "PENDING_DOA_APPROVAL" && t.requesterId !== userId;
  const [openSteps, people] = reassignable ? await Promise.all([
    query<{ key: string; label: string; holder: string | null }>(
      `SELECT s.step_key AS key, s.label, COALESCE(u.name, u.email) AS holder FROM ticket_approval_steps s LEFT JOIN users u ON u.id = s.assignee_ids[1]
       WHERE s.ticket_id = $1 AND s.state IN ('ACTIVE','WAITING') ORDER BY s.seq`, [ticketId]),
    query<{ id: string; name: string }>("SELECT id, COALESCE(name || ' (' || email || ')', email) AS name FROM users WHERE status = true ORDER BY name NULLS LAST, email"),
  ]) : [[], []];
  const events = extras.activity.map((a) => ({ id: a.id, who: a.who, text: actionText(a.action), remarks: a.remarks, at: new Date(a.at).toISOString() }));
  const activity = <TicketComments ticketId={ticketId} events={events} />;
  const factsCard = (
    <dl className="card grid grid-cols-2 gap-x-5 gap-y-4 p-5 sm:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
      {allFacts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-[#566074]">{k}</dt><dd className="break-words text-[13.5px] font-medium">{v}</dd></div>)}
    </dl>
  );
  const files = (
    <section className="card p-5">
      <h2 className="mb-3">Files</h2>
      {extras.files.length === 0 ? <p className="text-[13.5px] text-[#566074]">{canUpload ? "No files yet. Add them on the Files tab." : "No files."}</p> : (
        <ul className="space-y-2">
          {extras.files.map((f) => <li key={f.id}><a href={withBase(`/api/requests/${ticketId}/attachments/${f.id}`)} className="flex items-center gap-2 text-[13.5px] hover:underline"><Icon name="file" size={14} /><span className="truncate">{f.originalName}</span></a></li>)}
        </ul>
      )}
    </section>
  );

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[13px] text-[#566074]"><Link href="/dashboard" className="hover:text-[#050404]">Requests</Link><Icon name="next" size={11} /><span className="font-mono text-xs text-[#050404]">{t.requestId ?? "Draft"}</span></nav>
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div className="min-w-0 space-y-2">
          <h1 className="!text-[24px] sm:!text-[30px]">{t.title}</h1>
          <div className="flex flex-wrap items-center gap-2.5 text-[13.5px] text-[#566074]"><StatusBadge status={t.status} label={t.step && t.status === "PENDING_DOA_APPROVAL" ? `Waiting for ${shortStep(t.step)}` : undefined} />Raised {longDate(more?.createdAt)} by {t.requesterName}</div>
        </div>
        <div className="sm:text-right"><p className="q-figure text-[32px]">{money(t.amount, t.currency)}</p><p className="text-[12.5px] text-[#566074]">{t.items} item{t.items > 1 ? "s" : ""} · {t.currency}</p></div>
      </div>

      <SplitWarning split={more?.split ?? null} />
      {rejection ? (
        <div role="status" className="rounded-md bg-[#FEE8E6] px-4 py-3 text-[13.5px] text-[#B42318]"><p className="font-semibold">Rejected{rejection.stage ? ` at ${rejection.stage}` : ""}{rejection.by ? ` by ${rejection.by}` : ""}</p><p>{rejection.remarks}</p></div>
      ) : route.remarks && <div role="status" className="rounded-md bg-[#FEE8E6] px-4 py-3 text-[13.5px] text-[#B42318]"><p className="font-semibold">Sent back for details</p><p>{route.remarks}</p></div>}
      {quote && <p className="rounded-md bg-[#FFF3DB] px-4 py-3 text-[13.5px] text-[#8A5300]">{quote}</p>}
      <section className="card p-4"><RouteStrip route={route} /></section>
      {openSteps.length > 0 && <ReassignStep ticketId={ticketId} steps={openSteps} people={people} />}
      {canEdit && <Link className="btn-primary" href={`/requests/${ticketId}/edit`}>{t.status === "DRAFT" ? "Finish and submit" : "Correct and resubmit"}</Link>}
      {actions && actionsAreUrgent && <section className="card p-5 md:max-w-xl"><h2 className="mb-3">Next action</h2>{actions}</section>}

      <Tabs tabs={[
        { id: "overview", label: "Overview", panel: (
          <div className="flex flex-wrap items-start gap-5">
            <div className="min-w-0 flex-[999_1_560px] space-y-5">
              <Items items={extras.items.slice(0, 8)} currency={t.itemCurrency} />
              {t.description && <section className="card p-5"><h2 className="mb-1">Why it is needed</h2><p className="max-w-[75ch] text-[#2B2F3A]">{t.description}</p></section>}
              {factsCard}
            </div>
            <div className="min-w-0 flex-[1_1_320px] space-y-5 xl:max-w-[400px]">{activity}{files}</div>
          </div>
        ) },
        { id: "items", label: "Items", count: extras.items.length, panel: <Items items={extras.items} currency={t.itemCurrency} full /> },
        { id: "activity", label: "Activity", count: extras.activity.length, panel: <div className="max-w-3xl">{activity}</div> },
        { id: "files", label: "Files", count: extras.files.length, panel: <div className="card max-w-3xl p-5"><AttachmentList ticketId={ticketId} canDelete={canDeleteFiles} canUpload={canUpload} attachments={extras.files} /></div> },
      ]} />

      {actions && !actionsAreUrgent && <div>{actions}</div>}
      {route.mine && <DecisionButtons ticketId={ticketId} board={route.board} className="-mx-4 px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8" />}
    </div>
  );
}
