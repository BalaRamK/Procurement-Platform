import Link from "next/link";
import { queryOne } from "@/lib/db";
import { withBase } from "@/lib/base-path";
import { actionText, loadExtras, loadRoute, type TicketRow } from "@/lib/doa/views";
import type { SplitFlag } from "@/lib/doa/split";
import { DecisionButtons } from "@/components/doa/DecisionButtons";
import { RouteStrip } from "@/components/doa/RouteStrip";
import { Avatar, Icon, dateTime, money, words } from "@/components/doa/ui";
import { StatusBadge } from "@/components/ui/StatusBadge";

export function SplitWarning({ split }: { split: SplitFlag | null }) {
  if (!split) return null;
  return (
    <p className="rounded-md border border-[#F2D08A] bg-[#FFF3DB] px-3 py-2.5 text-[13.5px] text-[#8A5300]">
      Possible split purchase: with {split.requests.map((r, i) => <span key={r.id}>{i > 0 ? ", " : ""}<Link className="underline" href={`/requests/${r.id}`}>{r.requestId ?? "another request"}</Link></span>)} this comes to {money(split.combinedInr)}, above the {split.limitLabel} limit.
    </p>
  );
}

/** The right-hand pane: enough of a request to decide on it without leaving the inbox. */
export async function InboxDetail({ ticket: t, userId, position }: { ticket: TicketRow; userId: string; position: string }) {
  const [route, extras, more] = await Promise.all([
    loadRoute(t, userId),
    loadExtras(t.id),
    queryOne<{ head: string | null; budget: string | null; split: SplitFlag | null }>(
      "SELECT (SELECT label FROM doa_expense_heads h WHERE h.code = t.expense_head) AS head, budget_type AS budget, doa_snapshot->'split' AS split FROM tickets t WHERE id = $1", [t.id]),
  ]);
  const canEdit = t.requesterId === userId && t.flow === 2 && (t.status === "DRAFT" || t.status === "RETURNED_FOR_DETAILS");
  const facts: [string, string][] = [
    ["Requester", t.requesterName],
    ["Need by", t.needBy ?? "Not set"],
    // requests on the earlier route never had these
    ...(t.flow === 2 ? [["Expense head", more?.head ?? "Not set"], ["Budget", more?.budget ? words(more.budget) : "Not set"]] as [string, string][] : []),
  ];
  return (
    <>
      <div className="flex flex-1 flex-col gap-5 px-4 py-5 sm:px-8 sm:py-6">
        <Link href="/inbox" className="flex items-center gap-1.5 text-[13.5px] font-medium text-[#566074] lg:hidden"><Icon name="back" size={14} />Inbox{position && <span className="ml-auto font-normal">{position}</span>}</Link>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="min-w-0 space-y-1.5">
            <p className="font-mono text-xs text-[#566074]">{[t.requestId ?? "Draft", words(t.team), t.project].filter(Boolean).join(" · ")}</p>
            <h1 className="!text-[22px] sm:!text-[26px]">{t.title}</h1>
            <StatusBadge status={t.status} />
          </div>
          <div className="sm:text-right">
            <p className="q-figure text-[28px]">{money(t.amount, t.currency)}</p>
            <p className="text-[12.5px] text-[#566074]">{t.items} item{t.items > 1 ? "s" : ""} · priority {words(t.priority)}</p>
          </div>
        </div>
        <SplitWarning split={more?.split ?? null} />
        {route.remarks && <p className="rounded-md bg-[#FEE8E6] px-3 py-2.5 text-[13.5px] text-[#B42318]">{route.remarks}</p>}
        <RouteStrip route={route} />
        {t.description && <p className="max-w-[75ch] text-[#2B2F3A]">{t.description}</p>}
        <dl className="grid grid-cols-2 gap-4 rounded-lg bg-[#F7F8FA] p-4 xl:grid-cols-4">
          {facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-[#566074]">{k}</dt><dd className="break-words text-[13.5px] font-medium">{v}</dd></div>)}
        </dl>

        <section>
          <div className="mb-1 flex items-baseline justify-between"><h2 className="!text-[15px]">Line items</h2>{(route.mine || canEdit) && <Link href={`/requests/${t.id}`} className="q-link text-[13px]">Open full request</Link>}</div>
          <ul>
            {extras.items.slice(0, 6).map((it, i) => (
              <li key={i} className="flex justify-between gap-4 border-t border-[#DCDFE6] py-[9px] text-[13.5px]">
                <span className="min-w-0"><span className="font-medium">{it.name}</span> <span className="text-[#566074]">× {it.quantity ?? 1}</span></span>
                <span className="shrink-0 tabular-nums">{it.price == null ? "" : money(it.price * (it.quantity ?? 1), t.itemCurrency)}</span>
              </li>
            ))}
            {extras.items.length > 6 && <li className="border-t border-[#DCDFE6] py-[9px] text-[13px] text-[#566074]">and {extras.items.length - 6} more</li>}
          </ul>
        </section>

        {extras.files.length > 0 && (
          <section className="flex flex-wrap gap-2" aria-label="Files">
            {extras.files.map((f) => (
              <a key={f.id} href={withBase(`/api/requests/${t.id}/attachments/${f.id}`)} className="inline-flex h-9 max-w-full items-center gap-2 rounded-md border border-[#C3C8D2] px-3 text-[13px] hover:bg-[#F7F8FA]"><Icon name="file" size={14} /><span className="truncate">{f.originalName}</span></a>
            ))}
          </section>
        )}

        {extras.activity.length > 0 && (
          <section>
            <h2 className="mb-2 !text-[15px]">Activity</h2>
            <ul className="space-y-3">
              {extras.activity.slice(0, 5).map((a) => (
                <li key={a.id} className="flex gap-2.5 text-[13.5px]">
                  <Avatar name={a.who} size={26} />
                  <div className="min-w-0"><p><span className="font-medium">{a.who}</span> {actionText(a.action)} <span className="text-[#566074]">· {dateTime(a.at)}</span></p>{a.remarks && <p className="text-[#2B2F3A]">{a.remarks}</p>}</div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {route.mine ? <DecisionButtons key={t.id} ticketId={t.id} board={route.board} className="px-4 py-3 sm:px-8" /> : (
        <div className="sticky bottom-0 flex justify-end gap-2.5 border-t border-[#DCDFE6] bg-white px-4 py-3 sm:px-8">
          {canEdit ? <Link className="btn-primary max-sm:w-full" href={`/requests/${t.id}/edit`}>{t.status === "DRAFT" ? "Finish and submit" : "Correct and resubmit"}</Link>
            : <Link className="btn-secondary max-sm:w-full" href={`/requests/${t.id}`}>Open full request</Link>}
        </div>
      )}
    </>
  );
}
