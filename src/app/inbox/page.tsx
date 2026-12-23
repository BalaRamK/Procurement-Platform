import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { query } from "@/lib/db";
import { doaEnabled } from "@/lib/doa/enabled";
import { StatusBadge } from "@/components/ui/StatusBadge";

export const dynamic = "force-dynamic";

type Row = { id: string; requestId: string | null; title: string; requesterName: string; status: string; amountInr: number | null; needBy: string | null; days: number; step: string | null };
const COLS = "t.id, t.request_id, t.title, t.requester_name, t.status, t.amount_inr::float8 AS amount_inr, to_char(t.need_by_date, 'DD Mon') AS need_by, (current_date - t.updated_at::date) AS days, (SELECT string_agg(s.label, ' and ' ORDER BY s.seq) FROM ticket_approval_steps s WHERE s.ticket_id = t.id AND s.state = 'ACTIVE') AS step";

function List({ rows, empty }: { rows: Row[]; empty: string }) {
  if (rows.length === 0) return <p className="card p-4 text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="card divide-y divide-slate-200 dark:divide-slate-700">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={`/requests/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
            <span><span className="font-mono font-semibold">{r.requestId ?? "Draft"}</span> {r.title}<span className="block text-xs text-slate-500">{[r.requesterName, r.step && `with ${r.step}`, r.needBy && `need by ${r.needBy}`, r.days > 0 && `${r.days} day${r.days > 1 ? "s" : ""} waiting`].filter(Boolean).join(" · ")}</span></span>
            <span className="flex items-center gap-3">{r.amountInr != null && <span>₹{Math.round(r.amountInr).toLocaleString("en-IN")}</span>}<StatusBadge status={r.status} /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function InboxPage() {
  if (!doaEnabled()) notFound();
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/auth/signin");
  const waiting = await query<Row>(
    `SELECT ${COLS} FROM tickets t WHERE t.status = 'PENDING_DOA_APPROVAL' AND EXISTS
       (SELECT 1 FROM ticket_approval_steps s WHERE s.ticket_id = t.id AND s.state = 'ACTIVE' AND $1::uuid = ANY(s.assignee_ids))
     ORDER BY t.updated_at`,
    [session.user.id]
  );
  const mine = await query<Row>(`SELECT ${COLS} FROM tickets t WHERE t.requester_id = $1 AND t.flow_version = 2 ORDER BY t.updated_at DESC LIMIT 50`, [session.user.id]);
  return (
    <div className="space-y-6">
      <section className="space-y-2"><h1 className="text-xl font-semibold">Waiting for you</h1><List rows={waiting} empty="Nothing is waiting for your approval." /></section>
      <section className="space-y-2"><h2 className="text-lg font-semibold">Your requests</h2><List rows={mine} empty="You have not raised a request yet." /></section>
    </div>
  );
}
