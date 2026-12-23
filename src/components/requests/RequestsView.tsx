import Link from "next/link";
import { listTickets, visibleSql, type TicketRow, type Viewer } from "@/lib/doa/views";
import { AgeChip, Avatar, isWaiting, money, OVERDUE_DAYS, shortDate, shortStep, words } from "@/components/doa/ui";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PRIORITIES, TEAM_NAMES } from "@/types/db";
import { FilterSelect } from "./FilterSelect";

export type RequestsParams = { q?: string; view?: string; scope?: string; team?: string; priority?: string; over?: string; state?: string; sort?: string };

const COLUMNS: [string, (status: string) => boolean][] = [
  ["Draft", (s) => s === "DRAFT" || s === "RETURNED_FOR_DETAILS"],
  ["In approval", isWaiting],
  ["Production", (s) => s === "ASSIGNED_TO_PRODUCTION"],
  ["Order placed", (s) => s === "ORDER_PLACED"],
  ["Delivered", (s) => s === "DELIVERED_TO_REQUESTER" || s === "CONFIRMED_BY_REQUESTER"],
];
const DONE = ["CLOSED", "REJECTED"];
const SORTS: Record<string, string> = {
  id: "t.request_id", title: "lower(t.title)", requester: "lower(t.requester_name)", team: "t.team_name::text", status: "t.status::text",
  amount: "COALESCE(t.amount_inr, t.estimated_cost)", updated: "t.updated_at",
};
const HEADS: [string, string, string][] = [
  ["id", "ID", ""], ["title", "Request", ""], ["requester", "Requester", ""], ["team", "Team", ""], ["status", "Status", ""], ["amount", "Amount", "text-right"], ["updated", "Updated", "text-right"],
];
// only rupee amounts can be added up; older requests in other currencies were never converted
const rupees = (rows: TicketRow[]) => rows.reduce((sum, r) => sum + (r.currency === "INR" ? r.amount ?? 0 : 0), 0);

function Card({ t }: { t: TicketRow }) {
  return (
    <Link href={`/requests/${t.id}`} className="flex flex-col gap-2.5 rounded-lg border border-[#DCDFE6] bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,.04)] hover:border-[#8A91A0]">
      <span className="flex min-h-[20px] items-center justify-between gap-2"><span className="font-mono text-[11.5px] text-[#566074]">{t.requestId ?? "Draft"}</span>{t.status === "RETURNED_FOR_DETAILS" ? <StatusBadge status={t.status} /> : <AgeChip status={t.status} days={t.days} />}</span>
      <span className="text-sm font-semibold leading-snug">{t.title}{t.step && <span className="mt-0.5 block text-[12.5px] font-normal text-[#566074]">With {shortStep(t.step)}</span>}</span>
      <span className="flex items-center justify-between"><span title={t.requesterName}><Avatar name={t.requesterName} /><span className="sr-only">{t.requesterName}</span></span><span className="text-[13.5px] font-semibold tabular-nums">{money(t.amount, t.currency)}</span></span>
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
  const open = rows.filter((r) => !DONE.includes(r.status));
  const stuck = open.filter((r) => isWaiting(r.status) && r.days > OVERDUE_DAYS).length;
  const list = p.state === "done" ? rows.filter((r) => DONE.includes(r.status)) : p.state === "open" ? open : rows;
  // the board needs a computer's width, so a phone always gets the list
  const view = p.view === "list" ? "list" : "board";
  const href = (next: Partial<RequestsParams>) => {
    const q = new URLSearchParams(Object.entries({ ...p, ...next }).filter(([, v]) => v) as [string, string][]);
    return q.size ? `/dashboard?${q}` : "/dashboard";
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <h1>Requests pipeline</h1>
          {p.q && <p className="mt-1 text-[#566074]">Results for “{p.q}”. <Link className="q-link" href={href({ q: undefined })}>Clear search</Link></p>}
        </div>
        <dl className="flex gap-9">
          <div><dt className="text-xs text-[#566074]">Open value</dt><dd className="q-figure text-[22px]">{money(rupees(open))}</dd></div>
          <div><dt className="text-xs text-[#566074]">Waiting over {OVERDUE_DAYS} days</dt><dd className={`q-figure text-[22px] ${stuck > 0 ? "text-[#B42318]" : ""}`}>{stuck}</dd></div>
        </dl>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="q-switch max-md:!hidden" role="group" aria-label="Layout">
          <Link href={href({ view: "list" })} aria-current={view === "list" ? "true" : undefined}>List</Link>
          <Link href={href({ view: "board", state: undefined })} aria-current={view === "board" ? "true" : undefined}>Board</Link>
        </div>
        <span aria-hidden="true" className="mx-1.5 hidden h-6 w-px bg-[#C3C8D2] md:block" />
        <Link className="q-filter" href={href({ scope: "mine" })} aria-current={p.scope === "mine" ? "true" : undefined}>Mine</Link>
        <Link className="q-filter" href={href({ scope: undefined })} aria-current={p.scope !== "mine" ? "true" : undefined}>All requests</Link>
        <FilterSelect label="Team" value={p.team ?? ""} options={[{ value: "", label: "Any team", href: href({ team: undefined }) }, ...TEAM_NAMES.map((t) => ({ value: t, label: words(t), href: href({ team: t }) }))]} />
        <FilterSelect label="Priority" value={p.priority ?? ""} options={[{ value: "", label: "Any priority", href: href({ priority: undefined }) }, ...PRIORITIES.map((x) => ({ value: x, label: words(x), href: href({ priority: x }) }))]} />
        <Link className="q-filter" href={href({ over: p.over === "1" ? undefined : "1" })} aria-current={p.over === "1" ? "true" : undefined}>Over ₹1L</Link>
        {view === "list" && <FilterSelect label="Open or finished" value={p.state ?? ""} options={[{ value: "", label: "Open and finished", href: href({ state: undefined }) }, { value: "open", label: "Open", href: href({ state: "open" }) }, { value: "done", label: "Closed or rejected", href: href({ state: "done" }) }]} />}
      </div>

      {view === "board" && (
        <div className="relative hidden gap-4 overflow-x-auto pb-2 md:flex">
          {COLUMNS.map(([name, match]) => {
            const cards = open.filter((r) => match(r.status));
            return (
              <section key={name} aria-label={name} className="flex min-w-[250px] flex-1 flex-col gap-2.5">
                <div className="flex items-baseline justify-between px-1"><h2 className="!font-sans !text-sm !font-semibold !tracking-normal">{name} <span className="ml-1 font-mono text-xs font-normal text-[#566074]">{cards.length}</span></h2><span className="text-[12.5px] tabular-nums text-[#566074]">{money(rupees(cards))}</span></div>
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

      <div className={view === "list" ? "" : "md:hidden"}>
        <ul className="space-y-2.5 md:hidden">
          {list.slice(0, 100).map((t) => (
            <li key={t.id}><Link href={`/requests/${t.id}`} className="card block space-y-1.5 px-4 py-3.5">
              <span className="flex items-center justify-between gap-2"><span className="font-mono text-xs text-[#566074]">{t.requestId ?? "Draft"}</span><StatusBadge status={t.status} /></span>
              <span className="block text-[14.5px] font-semibold leading-snug">{t.title}</span>
              <span className="flex justify-between gap-3 text-[13px]"><span className="truncate text-[#566074]">{t.requesterName} · {words(t.team)}</span><span className="shrink-0 font-semibold tabular-nums">{money(t.amount, t.currency)}</span></span>
            </Link></li>
          ))}
        </ul>
        <div className="card hidden overflow-x-auto md:block">
          <table className="w-full min-w-[860px] text-[13.5px]">
            <caption className="sr-only">Requests</caption>
            <thead><tr className="border-b border-[#DCDFE6]">
              {HEADS.map(([key, label, align]) => (
                <th key={key} scope="col" className={`px-4 text-left ${align}`} aria-sort={sort === key ? (asc ? "ascending" : "descending") : undefined}>
                  <Link href={href({ sort: `${key}.${sort === key && !asc ? "asc" : "desc"}` })} className="hover:text-[#050404]">{label}{sort === key && <span aria-hidden="true"> {asc ? "↑" : "↓"}</span>}</Link>
                </th>
              ))}
            </tr></thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id} className="border-b border-[#DCDFE6] last:border-b-0 hover:bg-[#F7F8FA]">
                  <td className="whitespace-nowrap px-4 py-3 font-mono !text-xs text-[#566074]">{t.requestId ?? "Draft"}</td>
                  <td className="px-4 py-3"><Link href={`/requests/${t.id}`} className="font-medium hover:underline">{t.title}</Link></td>
                  <td className="px-4 py-3">{t.requesterName}</td>
                  <td className="px-4 py-3">{words(t.team)}</td>
                  <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">{money(t.amount, t.currency)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-[#566074]">{shortDate(t.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.length === 0 && <p className="card p-6 text-center text-[#566074]">No requests match.</p>}
      </div>
    </div>
  );
}
