import Link from "next/link";
import { queryOne } from "@/lib/db";
import { withBase } from "@/lib/base-path";
import { actionText, loadExtras, loadRoute, type Route, type TicketRow } from "@/lib/doa/views";
import { progress } from "@/lib/doa/progress";
import type { SplitFlag } from "@/lib/doa/split";
import { Changes } from "@/components/doa/Changes";
import { DecisionButtons } from "@/components/doa/DecisionButtons";
import { RouteStrip } from "@/components/doa/RouteStrip";
import { Icon, money, shortStep, words } from "@/components/doa/ui";
import { ItemsTable } from "@/components/requests/ItemsTable";
import { TicketComments } from "@/components/requests/TicketComments";
import { StatusBadge } from "@/components/ui/StatusBadge";

export function SplitWarning({ split }: { split: SplitFlag | null }) {
  if (!split) return null;
  return (
    <p className="rounded-md border border-[#F2D08A] bg-[#FFF3DB] px-3 py-2.5 text-[13.5px] text-[#8A5300]">
      Possible split purchase: with {split.requests.map((r, i) => <span key={r.id}>{i > 0 ? ", " : ""}<Link className="underline" href={`/requests/${r.id}`}>{r.requestId ?? "another request"}</Link></span>)} this comes to {money(split.combinedInr)}, above the {split.limitLabel} limit.
    </p>
  );
}

/** "Step 3 of 4: with you, together with Procurement Head. Then CFO." */
function routeLine(route: Route, days: number) {
  const at = progress(route);
  if (!at) return null;
  const current = route.stages.flat().filter((n) => n.state === "current");
  const partners = current.filter((n) => !n.mine).map((n) => shortStep(n.label)).join(" and ");
  const who = current.some((n) => n.mine)
    ? `with you${partners ? `, together with ${partners}` : ""}`
    : `with ${at.current}${days > 0 ? ` for ${days} day${days > 1 ? "s" : ""}` : ""}`;
  return `Step ${at.step} of ${at.of}: ${who}. ${at.then}`;
}

/** The right-hand pane: enough of a request to decide on it without leaving the inbox. */
export async function InboxDetail({ ticket: t, userId, position, buyer, readOnly }: { ticket: TicketRow; userId: string; position: string; buyer: boolean; readOnly: boolean }) {
  const [route, extras, more] = await Promise.all([
    loadRoute(t, userId),
    loadExtras(t.id),
    queryOne<{ head: string | null; budget: string | null; split: SplitFlag | null; original: number | null; rate: number | null }>(
      `SELECT (SELECT label FROM doa_expense_heads h WHERE h.code = t.expense_head) AS head, budget_type AS budget, doa_snapshot->'split' AS split,
         estimated_cost::float8 AS original, (doa_snapshot->'fxToInr'->>(cost_currency::text))::float8 AS rate FROM tickets t WHERE id = $1`, [t.id]),
  ]);
  const own = t.requesterId === userId;
  const canEdit = own && t.flow === 2 && (t.status === "DRAFT" || t.status === "RETURNED_FOR_DETAILS");
  const line = routeLine(route, t.days);
  const events = extras.activity.map((a) => ({ id: a.id, who: a.who, text: actionText(a.action), remarks: a.remarks, at: new Date(a.at).toISOString() }));
  const next = canEdit ? { href: `/requests/${t.id}/edit`, label: t.status === "DRAFT" ? "Finish and submit" : "Correct and resubmit" }
    : own && t.status === "DELIVERED_TO_REQUESTER" ? { href: `/requests/${t.id}`, label: "Confirm receipt" }
    : t.status === "ASSIGNED_TO_PRODUCTION" && buyer ? { href: `/requests/${t.id}#order`, label: "Record the order" }
    : null;

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 px-4 py-5 sm:px-8 sm:py-6">
        <Link href="/inbox" className="flex items-center gap-1.5 text-[13.5px] font-medium text-[#566074] lg:hidden"><Icon name="back" size={14} />Inbox{position && <span className="ml-auto font-normal">{position}</span>}</Link>
        <div className="flex flex-col gap-x-6 gap-y-2 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="font-mono text-xs text-[#566074]">{[t.requestId ?? "Draft", words(t.team), t.project].filter(Boolean).join(" · ")}</p>
            <h1 className="!text-[22px] sm:!text-[26px]">{t.title}</h1>
            <p className="text-[13.5px] text-[#566074]">{t.requesterName} · {t.needBy ? `need by ${t.needBy}` : "no date needed by"} · {words(t.priority)} priority</p>
            {!t.status.startsWith("PENDING_") && <StatusBadge status={t.status} />}
          </div>
          {/* on a phone the amount comes first: it is what the decision turns on */}
          <div className="order-first sm:order-none sm:text-right">
            <p className="q-figure text-[30px]">{money(t.amount, t.currency)}</p>
            <p className="text-[12.5px] text-[#566074]">{t.flow === 2 && more?.budget ? `${words(more.budget)} · ${more.head ?? ""}` : `${t.items} item${t.items > 1 ? "s" : ""}`}</p>
            {t.itemCurrency !== "INR" && more?.original != null && <p className="text-[12.5px] text-[#566074]">{money(more.original, t.itemCurrency)}{more.rate ? ` at 1 ${t.itemCurrency} = ${money(more.rate)}` : ""}</p>}
          </div>
        </div>
        <Changes status={t.status} activity={extras.activity} />
        <SplitWarning split={more?.split ?? null} />
        {route.remarks && <p className="rounded-md bg-[#FFEDE6] px-3 py-2.5 text-[13.5px] text-[#8F2A0C]"><span className="font-semibold">Sent back with: </span>{route.remarks}</p>}
        {t.description && <p className="max-w-[75ch] whitespace-pre-line text-[#2B2F3A]">{t.description}</p>}
        <div className="q-card rounded-lg border border-[#DCDFE6] p-1"><ItemsTable items={extras.items} currency={t.itemCurrency} total={t.itemCurrency === t.currency ? t.amount : null} /></div>

        {extras.files.length > 0 && (
          <section className="flex flex-wrap gap-2" aria-label="Files">
            {extras.files.map((f) => {
              const preview = /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(f.mimeType ?? "");
              return (
                <a key={f.id} href={withBase(`/api/requests/${t.id}/attachments/${f.id}${preview ? "?preview=1" : ""}`)} {...(preview ? { target: "_blank", rel: "noopener" } : {})}
                  className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-md border border-[#C3C8D2] px-3 text-[13px] hover:bg-[#F7F8FA]">
                  <Icon name="file" size={14} /><span className="truncate">{f.originalName}</span><span className="text-[#566074]">{preview ? "Preview" : "Download"}</span>
                </a>
              );
            })}
          </section>
        )}

        <details key={t.id} className="q-card rounded-lg bg-[#F7F8FA] px-4 py-3">
          <summary className="cursor-pointer text-[13.5px]">{line ? <span className="font-medium">{line} </span> : null}<span className="q-link">Show route</span></summary>
          <div className="pt-3"><RouteStrip route={route} /></div>
        </details>

        <TicketComments key={`talk-${t.id}`} ticketId={t.id} events={events} readOnly={readOnly} />
        <Link href={`/requests/${t.id}`} className="q-link self-start text-[13px]">Open full request</Link>
      </div>

      {route.mine ? (
        <DecisionButtons
          key={t.id} ticketId={t.id} requestId={t.requestId} requester={t.requesterName} amount={money(t.amount, t.currency)}
          large={(t.amount ?? 0) > 500000} board={route.board} finance={route.finance} budget={more?.budget ?? null} className="px-4 py-3 sm:px-8"
        />
      ) : next && (
        <div className="sticky bottom-0 flex justify-end border-t border-[#DCDFE6] bg-white px-4 py-3 sm:px-8"><Link className="btn-primary max-sm:w-full" href={next.href}>{next.label}</Link></div>
      )}
    </>
  );
}
