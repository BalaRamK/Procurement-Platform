import Link from "next/link";
import { redirect } from "next/navigation";
import { listTickets, visibleSql, waitingOn, type TicketRow, type Viewer } from "@/lib/doa/views";
import { isWaiting, money, OVERDUE_DAYS, words } from "@/components/doa/ui";
import { DownloadCsv } from "@/components/doa/DownloadCsv";
import { PhoneTabs } from "@/components/doa/PhoneTabs";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PRIORITIES, TEAM_NAMES } from "@/types/db";
import { plainStatus } from "@/lib/constants";
import { FilterSelect } from "./FilterSelect";

export type RequestsParams = { q?: string; view?: string; scope?: string; team?: string; priority?: string; over?: string; state?: string; sort?: string; n?: string };

const COLUMNS: [string, (status: string) => boolean][] = [
  ["Draft", (s) => s === "DRAFT" || s === "RETURNED_FOR_DETAILS"],
  ["In approval", isWaiting],
  ["Production", (s) => s === "ASSIGNED_TO_PRODUCTION"],
  ["Order placed", (s) => s === "ORDER_PLACED"],
  ["Delivered", (s) => s === "DELIVERED_TO_REQUESTER" || s === "CONFIRMED_BY_REQUESTER"],
];
const DONE = ["CLOSED", "REJECTED", "WITHDRAWN"];
const SORTS: Record<string, string> = {
  id: "t.request_id", title: "lower(t.title)", requester: "lower(t.requester_name)", team: "t.team_name::text", status: "t.status::text",
  amount: "COALESCE(t.amount_inr, t.estimated_cost)", updated: "t.updated_at", waiting: "since", need: "t.need_by_date",
};
const HEADS: [string, string, string][] = [
  ["title", "Request", ""], ["requester", "Requester", ""], ["amount", "Amount", "text-right"], ["status", "Status", ""], ["waiting", "Waiting on", ""], ["need", "Need by", ""],
];
// only rupee amounts can be added up; older requests in other currencies were never converted
const rupees = (rows: TicketRow[]) => rows.reduce((sum, r) => sum + (r.currency === "INR" ? r.amount ?? 0 : 0), 0);

const late = (t: TicketRow) => !!waitingOn(t) && t.days > OVERDUE_DAYS;
/** The counts across the top, which are also the filters. */
const TILES: [string, string, (t: TicketRow) => boolean][] = [
  ["open", "Open", (t) => !DONE.includes(t.status)],
  ["late", `Waiting over ${OVERDUE_DAYS} days`, late],
  ["returned", "Sent back", (t) => t.status === "RETURNED_FOR_DETAILS"],
  ["order", "To be ordered", (t) => t.status === "ASSIGNED_TO_PRODUCTION"],
  ["done", "Closed, rejected or withdrawn", (t) => DONE.includes(t.status)],
];

function Waiting({ t }: { t: TicketRow }) {
  const who = waitingOn(t);
  if (!who) return null;
  return (
    <span className="block">
      <span className="block">{who}</span>
      <span className={`block text-[12.5px] ${late(t) ? "font-semibold text-[#B42318]" : "text-[#566074]"}`}>{t.days < 1 ? "since today" : `${t.days} day${t.days > 1 ? "s" : ""}`}</span>
    </span>
  );
}

function Card({ t }: { t: TicketRow }) {
  return (
    <Link href={`/requests/${t.id}`} className="q-card flex flex-col gap-2 rounded-lg border border-[#DCDFE6] bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,.04)] hover:border-[#8A91A0]">
      <span className="flex items-start justify-between gap-2"><span className="text-sm font-semibold leading-snug">{t.title}</span>{t.status === "RETURNED_FOR_DETAILS" && <StatusBadge status={t.status} />}</span>
      <span className="flex items-baseline justify-between gap-2"><span className="min-w-0 truncate text-[12.5px] text-[#566074]">{t.requesterName}</span><span className="shrink-0 text-[13.5px] font-semibold tabular-nums">{money(t.amount, t.currency)}</span></span>
      {waitingOn(t) && <span className={`text-[12.5px] ${late(t) ? "font-semibold text-[#B42318]" : "text-[#566074]"}`}>{waitingOn(t)} · {t.days < 1 ? "today" : `${t.days}d`}</span>}
    </Link>
  );
}

/** Every request this person may see, as a board by stage or as a sortable list. */
export async function RequestsView({ viewer, params }: { viewer: Viewer; params: RequestsParams }) {
  const p = params ?? {};
  const [sortKey, dir] = (p.sort ?? "updated.desc").split(".");
  const sort = SORTS[sortKey] ? sortKey : "updated";
  const asc = dir === "asc";
  const rows = await listTickets(viewer, visibleSql(viewer), { q: p.q, mine: p.scope === "mine", team: p.team, priority: p.priority, over1L: p.over === "1" }, `${SORTS[sort]} ${asc ? "ASC" : "DESC"} NULLS LAST, t.id`, 1000);
  // typing a whole request number goes straight to it
  const exact = p.q && rows.find((r) => r.requestId?.toLowerCase() === p.q!.trim().toLowerCase());
  if (exact) redirect(`/requests/${exact.id}`);
  const open = rows.filter((r) => !DONE.includes(r.status));
  const done = rows.length - open.length;
  // a phone shows the list a hundred at a time
  const phoneLimit = Math.max(Number(p.n) || 100, 100);
  // searching looks everywhere; otherwise the list opens on what is still going on
  const state = TILES.some(([key]) => key === p.state) ? p.state! : p.state === "all" || p.q ? "all" : "open";
  const tile = TILES.find(([key]) => key === state);
  const list = tile ? rows.filter(tile[2]) : rows;
  // the board needs a computer's width, so a phone always gets the list
  const view = p.view === "board" ? "board" : "list";
  const href = (next: Partial<RequestsParams>) => {
    const q = new URLSearchParams(Object.entries({ ...p, ...next }).filter(([, v]) => v) as [string, string][]);
    return q.size ? `/dashboard?${q}` : "/dashboard";
  };
  const canRaise = viewer.role === "REQUESTER" || viewer.role === "SUPER_ADMIN";
  const csv = list.map((t) => [t.requestId ?? "Draft", t.title, t.requesterName, words(t.team), t.project, t.amount ?? "", t.currency, plainStatus(t.status), waitingOn(t) ?? "", waitingOn(t) ? t.days : "", t.needBy ?? ""]);

  return (
    <div className="space-y-4 max-lg:flex max-lg:min-h-[calc(100dvh-var(--q-top)-40px)] max-lg:flex-col">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1>Requests</h1>
          <p className="mt-1 text-[13px] text-[#566074]">{p.q ? <>Results for “{p.q}”. <Link className="q-link" href={href({ q: undefined })}>Clear search</Link></> : `Open value ${money(rupees(open))}`}</p>
        </div>
        <div className="flex gap-2">
          <DownloadCsv name="requests.csv" head={["Request", "Title", "Requester", "Team", "Department or project", "Amount", "Currency", "Status", "Waiting on", "Days waiting", "Need by"]} rows={csv} />
          <Link className="btn-secondary max-md:!hidden" href={href({ view: view === "board" ? undefined : "board", state: undefined })}>{view === "board" ? "List view" : "Board view"}</Link>
        </div>
      </div>

      {view === "list" && (
        <nav aria-label="Show" className="q-row flex gap-2.5 overflow-x-auto max-md:flex-wrap max-md:gap-2">
          {TILES.map(([key, label, match]) => {
            const n = rows.filter(match).length;
            const on = key === state;
            return (
              <Link key={key} href={href({ state: on ? "all" : key === "open" && !p.q ? undefined : key, n: undefined })} aria-current={on ? "true" : undefined}
                className={`card min-w-[132px] flex-1 px-4 py-3 max-md:flex max-md:min-w-0 max-md:flex-none max-md:items-center max-md:gap-2 max-md:px-3 max-md:py-1.5 ${on ? "!border-[#050404] shadow-[inset_0_0_0_1px_#050404]" : "hover:!border-[#8A91A0]"}`}>
                <span className={`q-figure block text-[24px] max-md:text-[15px] ${key === "late" && n > 0 ? "!text-[#B42318]" : ""}`}>{n}</span>
                <span className="block text-[12.5px] text-[#566074]">{label}</span>
              </Link>
            );
          })}
        </nav>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Link className="q-filter" href={href({ scope: "mine" })} aria-current={p.scope === "mine" ? "true" : undefined}>Mine</Link>
        <Link className="q-filter" href={href({ scope: undefined })} aria-current={p.scope !== "mine" ? "true" : undefined}>Everything I can see</Link>
        <FilterSelect label="Team" value={p.team ?? ""} options={[{ value: "", label: "Any team", href: href({ team: undefined }) }, ...TEAM_NAMES.map((t) => ({ value: t, label: words(t), href: href({ team: t }) }))]} />
        <FilterSelect label="Priority" value={p.priority ?? ""} options={[{ value: "", label: "Any priority", href: href({ priority: undefined }) }, ...PRIORITIES.map((x) => ({ value: x, label: words(x), href: href({ priority: x }) }))]} />
        <Link className="q-filter" href={href({ over: p.over === "1" ? undefined : "1" })} aria-current={p.over === "1" ? "true" : undefined}>Over ₹1L</Link>
      </div>

      {view === "board" && (
        <div className="relative hidden gap-4 overflow-x-auto pb-2 md:flex">
          {COLUMNS.map(([name, match]) => {
            const cards = open.filter((r) => match(r.status));
            return (
              <section key={name} aria-label={name} className={`flex flex-col gap-2.5 ${cards.length > 0 ? "min-w-[240px] flex-1" : "w-[136px] shrink-0"}`}>
                <div className="flex items-baseline justify-between px-1"><h2 className="!font-sans !text-sm !font-semibold !tracking-normal">{name} <span className="ml-1 font-mono text-xs font-normal text-[#566074]">{cards.length}</span></h2>{cards.length > 0 && <span className="text-[12.5px] tabular-nums text-[#566074]">{money(rupees(cards))}</span>}</div>
                <div className="flex min-h-[120px] flex-col gap-2.5 rounded-[10px] bg-[#E4E6EC] p-2">
                  {cards.slice(0, 40).map((t) => <Card key={t.id} t={t} />)}
                  {cards.length === 0 && <p className="p-3 text-center text-[13px] text-[#566074]">None</p>}
                  {cards.length > 40 && <Link href={href({ view: "list", state: "open" })} className="q-link p-2 text-center text-[13px]">{cards.length - 40} more in the list</Link>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {view === "board" && done > 0 && (
        <p className="hidden text-[13px] text-[#566074] md:block">The board shows open requests only. <Link className="q-link" href={href({ view: "list", state: "done" })}>See {done} closed or rejected</Link></p>
      )}

      <div className={view === "list" ? "" : "md:hidden"}>
        <ul className="space-y-2.5 md:hidden">
          {list.slice(0, phoneLimit).map((t) => (
            <li key={t.id}><Link href={`/requests/${t.id}`} className="card block space-y-1.5 px-4 py-3.5">
              <span className="flex items-start justify-between gap-3"><span className="text-[14.5px] font-semibold leading-snug">{t.title}</span><span className="shrink-0 font-semibold tabular-nums">{money(t.amount, t.currency)}</span></span>
              <span className="block truncate text-[13px] text-[#566074]">{t.requesterName} · {words(t.team)}</span>
              <span className="flex flex-wrap items-center gap-2 text-[12.5px]"><StatusBadge status={t.status} />{waitingOn(t) && <span className={late(t) ? "font-semibold text-[#B42318]" : "text-[#566074]"}>{waitingOn(t)} · {t.days < 1 ? "today" : `${t.days}d`}</span>}</span>
            </Link></li>
          ))}
        </ul>
        {list.length > phoneLimit && (
          <p className="p-2 text-center text-[13px] text-[#566074] md:hidden">Showing {phoneLimit} of {list.length}. <Link className="q-link" scroll={false} href={href({ n: String(phoneLimit + 100) })}>Show more</Link></p>
        )}
        {list.length > 0 && (
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full min-w-[820px] text-[13.5px]">
              <caption className="sr-only">Requests</caption>
              <thead><tr className="border-b border-[#DCDFE6]">
                {HEADS.map(([key, label, align]) => (
                  <th key={key} scope="col" className={`px-4 ${align || "text-left"}`} aria-sort={sort === key ? (asc ? "ascending" : "descending") : undefined}>
                    <Link href={href({ sort: `${key}.${sort === key && !asc ? "asc" : "desc"}` })} className="hover:text-[#050404]">{label}{sort === key && <span aria-hidden="true"> {asc ? "↑" : "↓"}</span>}</Link>
                  </th>
                ))}
              </tr></thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id} className="border-b border-[#DCDFE6] align-top last:border-b-0 hover:bg-[#F7F8FA]">
                    <td className="px-4 py-3"><Link href={`/requests/${t.id}`} className="font-medium hover:underline">{t.title}</Link><span className="block font-mono text-xs text-[#566074]">{t.requestId ?? "Draft"}</span></td>
                    <td className="px-4 py-3">{t.requesterName}<span className="block text-[12.5px] text-[#566074]">{words(t.team)}</span></td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">{money(t.amount, t.currency)}</td>
                    <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
                    <td className="px-4 py-3"><Waiting t={t} /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-[#566074]">{t.needBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.length === 0 && (
          <p className="card p-6 text-center text-[#566074]">
            No requests here. {(p.q || p.team || p.priority || p.over || p.scope || state !== "all") && <Link className="q-link" href="/dashboard?state=all">Show everything</Link>}
            {canRaise && <> <Link className="q-link" href="/requests/new">Raise a request</Link></>}
          </p>
        )}
        {rows.length === 1000 && <p className="mt-2 text-center text-[13px] text-[#566074]">Showing the first 1000. Search or filter to find others.</p>}
      </div>
      <PhoneTabs active="requests" canRaise={canRaise} />
    </div>
  );
}
