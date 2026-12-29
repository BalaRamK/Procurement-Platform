import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { doaEnabled } from "@/lib/doa/enabled";
import { inboxCounts, listTickets, viewSql, visibleSql, waitingOn, type InboxView, type ListFilter, type TicketRow, type Viewer } from "@/lib/doa/views";
import { OVERDUE_DAYS, isWaiting, money, words } from "@/components/doa/ui";
import { PhoneTabs } from "@/components/doa/PhoneTabs";
import { InboxDetail } from "@/components/inbox/InboxDetail";
import { InboxKeys } from "@/components/inbox/InboxKeys";
import { Chip, StatusBadge } from "@/components/ui/StatusBadge";
import { isReadOnlyViewer } from "@/lib/ticket-access";
import { getPrimaryRole, type TeamName, type TicketStatus } from "@/types/db";

export const dynamic = "force-dynamic";

const VIEWS: [InboxView, string, string][] = [
  ["todo", "For you", "Nothing needs you right now."],
  ["waiting", "Waiting", "None of your requests are waiting on anyone."],
  ["drafts", "Drafts", "No drafts."],
  ["all", "All", "No requests yet."],
];
/** What the person is being asked to do with a request in "For you". */
function asked(r: TicketRow, userId: string): [string, string] {
  if (r.status === "RETURNED_FOR_DETAILS" && r.requesterId === userId) return ["orange", "Sent back to you"];
  if (r.status === "DELIVERED_TO_REQUESTER" && r.requesterId === userId) return ["orange", "Confirm receipt"];
  if (r.status === "ASSIGNED_TO_PRODUCTION") return ["blue", "To order"];
  if (r.status === "ORDER_PLACED") return ["blue", "To deliver"];
  return ["orange", "Approve"];
}
const FILTERS: [string, string, ListFilter][] = [
  ["over", "Over ₹1,00,000", { over1L: true }],
  ["eng", "Engineering team", { team: "ENGINEERING" }],
  ["urgent", "Urgent priority", { priority: "URGENT" }],
];

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ view?: string; f?: string; id?: string; n?: string }> }) {
  if (!doaEnabled()) notFound();
  const user = (await getServerSession(authOptions))?.user;
  if (!user?.id) redirect("/auth/signin");
  const params = await searchParams;
  const viewer: Viewer = { id: user.id, role: user.activeRole ?? getPrimaryRole(user.roles), team: user.team ?? null };
  const counts = await inboxCounts(viewer);
  const canRaise = !!user.roles?.some((r) => r === "REQUESTER" || r === "SUPER_ADMIN");
  // with nothing chosen, open on what needs this person first
  const [view, heading, empty] = VIEWS.find(([key]) => key === params.view) ?? VIEWS[0];
  const filter = FILTERS.find(([key]) => key === params.f);
  const limit = Math.min(Math.max(Number(params.n) || 100, 100), 1000);
  // one extra row shows whether there is more to see
  const found = await listTickets(viewer, viewSql(view, viewer), filter?.[2], view === "all" || view === "drafts" ? "t.updated_at DESC" : "since", limit + 1);
  const rows = found.slice(0, limit);
  // an empty "For you" shows where the person's own requests have got to
  const mine = view === "todo" && !filter && rows.length === 0 ? await listTickets(viewer, visibleSql(viewer), { mine: true }, "t.updated_at DESC", 5) : [];
  const more = found.length > limit;
  // a request just decided on leaves the list, and the next one opens in its place
  const at = Math.max(0, rows.findIndex((r) => r.id === params.id));
  const selected = rows[at];
  const chosen = !!params.id && selected?.id === params.id;
  const readOnly = !!selected && (await isReadOnlyViewer(user.roles, (user.team ?? null) as TeamName | null,
    { requesterId: selected.requesterId, status: selected.status as TicketStatus, teamName: selected.team as TeamName }, selected.id, user.id));
  const href = (next: { view?: string; f?: string | null; id?: string; n?: number }) => {
    const q = new URLSearchParams({ view: next.view ?? view });
    const f = next.f === undefined ? filter?.[0] : next.f;
    if (f) q.set("f", f);
    if (next.id) q.set("id", next.id);
    // a longer list stays long while moving within the same view
    const n = next.n ?? (!next.view && next.f === undefined && limit > 100 ? limit : 0);
    if (n) q.set("n", String(n));
    return `/inbox?${q}`;
  };

  return (
    <div className="lg:flex lg:h-[calc(100dvh-var(--q-top))]">
      <section aria-label={heading} className={`flex shrink-0 flex-col px-4 py-5 lg:flex max-lg:min-h-[calc(100dvh-var(--q-top))] lg:w-[360px] lg:border-r lg:border-[#DCDFE6] xl:w-[420px] ${chosen ? "hidden" : ""}`}>
        <div className="flex items-center justify-between gap-3">
          <h1 className="!text-[22px]">{heading}</h1>
          <details key={filter?.[0] ?? "none"} className="relative">
            <summary className="q-filter cursor-pointer list-none">{filter ? filter[1] : "Filter"}</summary>
            <nav aria-label="Filters" className="absolute right-0 top-full z-30 mt-1 w-56 rounded-lg border border-[#DCDFE6] bg-white p-1.5 shadow-[0_8px_24px_rgba(16,24,40,.14)]">
              {FILTERS.map(([key, label]) => (
                <Link key={key} href={href({ f: key })} aria-current={filter?.[0] === key ? "true" : undefined} className={`block rounded-md px-3 py-2.5 text-[13.5px] hover:bg-[#F7F8FA] ${filter?.[0] === key ? "font-semibold" : ""}`}>{label}</Link>
              ))}
              {filter && <Link href={href({ f: null })} className="q-link block px-3 py-2.5 text-[13.5px]">Clear filter</Link>}
            </nav>
          </details>
        </div>
        <nav aria-label="Inbox views" className="q-switch q-row my-3 w-full overflow-x-auto">
          {VIEWS.map(([key, label]) => (
            <Link key={key} href={href({ view: key })} aria-current={key === view ? "page" : undefined} className="flex-1 justify-center gap-1.5 !h-9 !px-2">
              {label}<span className="font-mono text-xs font-normal text-[#566074]">{counts[key]}</span>
            </Link>
          ))}
        </nav>
        <p className="mb-2 text-[12.5px] text-[#566074]">{view === "all" || view === "drafts" ? "Newest first" : "Longest waiting first"}</p>
        <ul className="flex-1 space-y-2.5 lg:-mx-1 lg:overflow-y-auto lg:px-1 lg:pb-2">
          {rows.length === 0 && (
            <li className="card space-y-2 p-5 text-[#566074]">
              <p>{filter ? "Nothing matches this filter." : empty}</p>
              {!filter && view !== "all" && <p><Link className="q-link" href="/dashboard?view=list">See all requests</Link>{canRaise && <> or <Link className="q-link" href="/requests/new">raise a new one</Link></>}.</p>}
            </li>
          )}
          {mine.length > 0 && (
            <li>
              <h2 className="mb-2 mt-2 !font-sans !text-[13px] !font-semibold !tracking-normal">Your recent requests</h2>
              <ul className="space-y-2">
                {mine.map((r) => (
                  <li key={r.id}>
                    <Link href={`/requests/${r.id}`} className="q-card block space-y-1 rounded-lg border border-[#DCDFE6] bg-white px-4 py-3">
                      <span className="flex items-start justify-between gap-3"><span className="text-[14px] font-semibold leading-snug">{r.title}</span><span className="shrink-0 tabular-nums">{money(r.amount, r.currency)}</span></span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[#566074]"><StatusBadge status={r.status} />{waitingOn(r) && <span>With {waitingOn(r)}</span>}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          )}
          {rows.map((r) => {
            const on = r.id === selected?.id;
            const [tone, what] = asked(r, user.id!);
            return (
              <li key={r.id}>
                <Link href={href({ id: r.id })} scroll={false} aria-current={on ? "true" : undefined}
                  className={`q-card block space-y-1 rounded-lg border bg-white px-4 py-3.5 ${on ? "border-[#DCDFE6] lg:border-[#F76641] lg:shadow-[inset_0_0_0_1px_#F76641]" : "border-[#DCDFE6] hover:border-[#8A91A0]"}`}>
                  <span className="flex items-start justify-between gap-3"><span className="text-[14.5px] font-semibold leading-snug">{r.title}</span><span className="shrink-0 font-semibold tabular-nums">{money(r.amount, r.currency)}</span></span>
                  <span className="block truncate text-[13px] text-[#566074]">{r.requesterName} · {words(r.team)}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
                    {view === "todo" ? <Chip tone={tone}>{what}</Chip> : <StatusBadge status={r.status} />}
                    {isWaiting(r.status) && <span className={r.days > OVERDUE_DAYS ? "font-semibold text-[#B42318]" : "text-[#566074]"}>{r.days < 1 ? "Today" : `${r.days} day${r.days > 1 ? "s" : ""}`}</span>}
                    {(r.priority === "HIGH" || r.priority === "URGENT") && <span className="font-semibold text-[#8A5300]">{words(r.priority)}</span>}
                  </span>
                </Link>
              </li>
            );
          })}
          {more && (
            <li className="p-2 text-center text-[13px] text-[#566074]">
              Showing {rows.length}{filter ? "" : ` of ${counts[view]}`}.{" "}
              {limit < 1000 ? <Link className="q-link" scroll={false} href={href({ n: limit + 100 })}>Show more</Link> : "Search to find older ones."}
            </li>
          )}
        </ul>
        <p className="mt-3 hidden gap-4 text-xs text-[#566074] lg:flex">
          {[["J K", "Move"], ...(view === "todo" ? [["A", "Approve"], ["C", "Send back"], ["R", "Reject"]] : [])].map(([k, what]) => <span key={k}><kbd className="rounded border border-[#C3C8D2] bg-white px-1.5 font-mono text-[11px]">{k}</kbd> {what}</span>)}
        </p>
        <PhoneTabs active="inbox" canRaise={canRaise} />
      </section>

      <section aria-label="Selected request" className={`min-w-0 flex-1 q-pane flex-col bg-white lg:flex lg:overflow-y-auto ${chosen ? "flex min-h-[calc(100dvh-var(--q-top))]" : "hidden"}`}>
        {selected ? <InboxDetail ticket={selected} userId={user.id} buyer={!!user.roles?.some((r) => r === "PRODUCTION" || r === "SUPER_ADMIN")} position={view === "todo" ? `${at + 1} of ${rows.length}` : ""} readOnly={readOnly} /> : <p className="m-auto p-8 text-[#566074]">Choose a request to see it here.</p>}
      </section>
      <InboxKeys prev={at > 0 ? href({ id: rows[at - 1].id }) : null} next={rows[at + 1] ? href({ id: rows[at + 1].id }) : null} />
    </div>
  );
}
