import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { doaEnabled } from "@/lib/doa/enabled";
import { inboxCounts, listTickets, viewSql, type InboxView, type ListFilter, type Viewer } from "@/lib/doa/views";
import { AgeChip, Avatar, money, words } from "@/components/doa/ui";
import { InboxDetail } from "@/components/inbox/InboxDetail";
import { InboxKeys } from "@/components/inbox/InboxKeys";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { getPrimaryRole } from "@/types/db";

export const dynamic = "force-dynamic";

const VIEWS: [InboxView, string, string][] = [
  ["approve", "Needs my approval", "Nothing is waiting for your approval."],
  ["order", "To order and deliver", "Nothing to order or deliver."],
  ["waiting", "Waiting on others", "None of your requests are waiting."],
  ["receive", "To receive", "No deliveries to confirm."],
  ["drafts", "Drafts", "No drafts or sent-back requests."],
  ["all", "All requests", "No requests yet."],
];
const FILTERS: [string, string, ListFilter][] = [
  ["over", "Over ₹1,00,000", { over1L: true }],
  ["eng", "Engineering team", { team: "ENGINEERING" }],
  ["urgent", "Urgent priority", { priority: "URGENT" }],
];

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ view?: string; f?: string; id?: string }> }) {
  if (!doaEnabled()) notFound();
  const user = (await getServerSession(authOptions))?.user;
  if (!user?.id) redirect("/auth/signin");
  const params = await searchParams;
  const viewer: Viewer = { id: user.id, role: user.activeRole ?? getPrimaryRole(user.roles), team: user.team ?? null };
  const counts = await inboxCounts(viewer);
  const shown = VIEWS.filter(([key]) => key !== "order" || viewer.role === "PRODUCTION");
  // with nothing chosen, open on what needs this person first
  const [view, heading, empty] = shown.find(([key]) => key === params.view) ?? shown.find(([key]) => counts[key] > 0) ?? shown[0];
  const filter = FILTERS.find(([key]) => key === params.f);
  const rows = await listTickets(viewer, viewSql(view, viewer), filter?.[2], view === "all" || view === "drafts" ? "t.updated_at DESC" : "t.updated_at", 100);
  // a request just decided on leaves the list, and the next one opens in its place
  const at = Math.max(0, rows.findIndex((r) => r.id === params.id));
  const selected = rows[at];
  const chosen = !!params.id && selected?.id === params.id;
  const href = (next: { view?: string; f?: string | null; id?: string }) => {
    const q = new URLSearchParams({ view: next.view ?? view });
    const f = next.f === undefined ? filter?.[0] : next.f;
    if (f) q.set("f", f);
    if (next.id) q.set("id", next.id);
    return `/inbox?${q}`;
  };

  return (
    <div className="lg:flex lg:h-[calc(100dvh-var(--q-top))]">
      <aside className={`shrink-0 border-[#DCDFE6] px-3 py-3 lg:block lg:w-[220px] lg:overflow-y-auto lg:border-r lg:py-5 ${chosen ? "hidden" : ""}`}>
        <h2 className="hidden px-2.5 pb-1.5 !font-sans !text-xs !font-semibold !tracking-normal !text-[#566074] lg:block">Views</h2>
        <nav aria-label="Inbox views" className="q-row flex gap-1 overflow-x-auto lg:flex-col lg:gap-0.5">
          {shown.map(([key, label]) => (
            <Link key={key} href={href({ view: key })} aria-current={key === view ? "page" : undefined}
              className={`flex h-9 shrink-0 items-center justify-between gap-2 rounded-md px-2.5 text-[13.5px] font-medium ${key === view ? "bg-white text-[#050404] shadow-[0_1px_2px_rgba(16,24,40,.06)]" : "text-[#2B2F3A] hover:bg-[#E4E6EC]"}`}>
              {label}<span className="font-mono text-xs font-normal text-[#566074]">{counts[key]}</span>
            </Link>
          ))}
        </nav>
        <h2 className="hidden px-2.5 pb-1.5 pt-6 !font-sans !text-xs !font-semibold !tracking-normal !text-[#566074] lg:block">Saved filters</h2>
        <nav aria-label="Saved filters" className="q-row mt-2 flex gap-1.5 overflow-x-auto lg:mt-0 lg:flex-col lg:gap-0.5">
          {FILTERS.map(([key, label]) => (
            <Link key={key} href={href({ f: filter?.[0] === key ? null : key })} aria-current={filter?.[0] === key ? "true" : undefined}
              className={`flex h-8 shrink-0 items-center rounded-md px-2.5 text-[13.5px] ${filter?.[0] === key ? "bg-[#050404] text-white" : "text-[#2B2F3A] hover:bg-[#E4E6EC] max-lg:border max-lg:border-[#C3C8D2] max-lg:bg-white"}`}>{label}</Link>
          ))}
        </nav>
      </aside>

      <section aria-label={heading} className={`flex shrink-0 flex-col px-4 py-5 lg:flex lg:w-[340px] lg:border-r lg:border-[#DCDFE6] xl:w-[400px] ${chosen ? "hidden" : ""}`}>
        <h1 className="!text-[22px]">{heading}</h1>
        <p className="mb-3 text-[12.5px] text-[#566074]">{view === "all" || view === "drafts" ? "Newest first" : "Longest waiting first"}{filter ? ` · ${filter[1]}` : ""}</p>
        <ul className="flex-1 space-y-2.5 lg:-mx-1 lg:overflow-y-auto lg:px-1 lg:pb-2">
          {rows.length === 0 && <li className="card p-5 text-[#566074]">{filter ? "Nothing matches this filter." : empty}</li>}
          {rows.map((r) => {
            const on = r.id === selected?.id;
            return (
              <li key={r.id}>
                <Link href={href({ id: r.id })} scroll={false} aria-current={on ? "true" : undefined}
                  className={`block space-y-1.5 rounded-lg border bg-white px-4 py-3.5 ${on ? "border-[#DCDFE6] lg:border-[#F76641] lg:shadow-[inset_0_0_0_1px_#F76641]" : "border-[#DCDFE6] hover:border-[#8A91A0]"}`}>
                  <span className="flex min-h-[20px] items-center justify-between gap-2"><span className="font-mono text-xs text-[#566074]">{r.requestId ?? "Draft"}</span>{r.status.startsWith("PENDING_") ? <AgeChip status={r.status} days={r.days} step={r.step} /> : <StatusBadge status={r.status} />}</span>
                  <span className="block text-[14.5px] font-semibold leading-snug">{r.title}</span>
                  <span className="flex items-center gap-2 text-[13px]"><Avatar name={r.requesterName} /><span className="min-w-0 truncate text-[#566074]">{r.requesterName} · {words(r.team)}</span><span className="ml-auto shrink-0 font-semibold tabular-nums">{money(r.amount, r.currency)}</span></span>
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 hidden gap-4 text-xs text-[#566074] lg:flex">
          {[["J K", "Move"], ...(view === "approve" ? [["A", "Approve"], ["C", "Send back"], ["R", "Reject"]] : [])].map(([k, what]) => <span key={k}><kbd className="rounded border border-[#C3C8D2] bg-white px-1.5 font-mono text-[11px]">{k}</kbd> {what}</span>)}
        </p>
      </section>

      <section aria-label="Selected request" className={`min-w-0 flex-1 flex-col bg-white lg:flex lg:overflow-y-auto ${chosen ? "flex min-h-[calc(100dvh-var(--q-top))]" : "hidden"}`}>
        {selected ? <InboxDetail ticket={selected} userId={user.id} position={view === "approve" ? `${at + 1} of ${rows.length} to approve` : ""} /> : <p className="m-auto p-8 text-[#566074]">Choose a request to see it here.</p>}
      </section>
      <InboxKeys prev={at > 0 ? href({ id: rows[at - 1].id }) : null} next={rows[at + 1] ? href({ id: rows[at + 1].id }) : null} />
    </div>
  );
}
