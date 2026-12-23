import { OpenTicketsReportDownload } from "@/components/admin/OpenTicketsReportDownload";
import { OPEN_TICKET_REPORT_HEADERS, type OpenTicketReportRow } from "@/lib/open-ticket-report";
import { shortStep, words } from "@/components/doa/ui";
import { formatApprovalDuration } from "@/lib/approval-sla";

/** Hours each level should take: a day for the first look, two days for everyone after. The same targets as the older report. */
const target = (label: string) => (label === "L1 manager" || label === "Dept head" ? 24 : 48);

type Props = {
  kpis: [string, string, string?][];
  levels: { label: string; hours: number; n: number }[];
  statuses: { label: string; count: number }[];
  report: OpenTicketReportRow[];
};

export function InsightsView({ kpis, levels, statuses, report }: Props) {
  const longest = Math.max(1, ...levels.map((l) => Math.max(l.hours, target(l.label)))) * 1.1;
  const most = Math.max(1, ...statuses.map((s) => s.count));
  const late = levels.filter((l) => l.hours > target(l.label));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4"><h1>Insights</h1><a href="#open-requests" className="btn-secondary">Open requests report</a></div>

      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpis.map(([label, value, note]) => <div key={label} className="card px-5 py-4"><dt className="text-[12.5px] text-[#566074]">{label}</dt><dd className="q-figure mt-1 text-[28px]">{value}</dd>{note && <dd className="text-xs text-[#566074]">{note}</dd>}</div>)}
      </dl>

      <div className="grid items-stretch gap-5 xl:grid-cols-2">
        <section className="card space-y-3.5 px-6 py-5">
          <div className="flex items-baseline justify-between gap-3"><h2>Average approval time by level</h2><span className="flex items-center gap-1.5 text-xs text-[#566074]"><span aria-hidden="true" className="h-3 w-0.5 bg-[#F76641]" />Target</span></div>
          {levels.length === 0 && <p className="text-[#566074]">No approvals measured yet.</p>}
          <ul className="space-y-3">
            {levels.map((l) => (
              <li key={l.label} className="grid grid-cols-[110px_minmax(0,1fr)_72px] items-center gap-3 text-[13.5px] sm:grid-cols-[150px_minmax(0,1fr)_72px]">
                <span title={`${l.n} approvals measured`}>{shortStep(l.label)}</span>
                <span aria-hidden="true" className="relative h-3.5 rounded-[3px] bg-[#F1F2F5]">
                  <span className={`absolute inset-y-0 left-0 rounded-[3px] ${l.hours > target(l.label) ? "bg-[#B42318]" : "bg-[#050404]"}`} style={{ width: `${Math.max(0.5, (l.hours / longest) * 100)}%` }} />
                  <span className="absolute -top-1 h-[22px] w-0.5 bg-[#F76641]" style={{ left: `${(target(l.label) / longest) * 100}%` }} />
                </span>
                <span className="text-right font-medium tabular-nums">{formatApprovalDuration(l.hours)}</span>
              </li>
            ))}
          </ul>
          {late.length > 0 && <p className="text-[12.5px] text-[#566074]">Over target: {late.map((l) => shortStep(l.label)).join(", ")}.</p>}
        </section>

        <section className="card space-y-3.5 px-6 py-5">
          <h2>Requests by status</h2>
          <ul className="space-y-3">
            {statuses.map((s) => (
              <li key={s.label} className="grid grid-cols-[110px_minmax(0,1fr)_40px] items-center gap-3 text-[13.5px] sm:grid-cols-[200px_minmax(0,1fr)_40px]">
                <span>{s.label}</span>
                <span aria-hidden="true" className="h-3.5 rounded-[3px] bg-[#F1F2F5]"><span className="block h-full rounded-[3px] bg-[#050404]" style={{ width: `${(s.count / most) * 100}%` }} /></span>
                <span className="text-right font-medium tabular-nums">{s.count}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section id="open-requests" className="card scroll-mt-20 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4"><h2>Open requests</h2><OpenTicketsReportDownload rows={report} /></div>
        <div className="overflow-x-auto border-t border-[#DCDFE6]">
          <table className="w-full min-w-[960px] text-left">
            <caption className="sr-only">Open requests</caption>
            <thead><tr className="border-b border-[#DCDFE6]">{OPEN_TICKET_REPORT_HEADERS.map((h) => <th key={h} scope="col" className="px-4">{h}</th>)}</tr></thead>
            <tbody>
              {report.map((r) => (
                <tr key={`${r.requestId}-${r.slNo}`} className="border-b border-[#DCDFE6] align-top last:border-b-0">
                  <td className="px-4 py-2.5 tabular-nums text-[#566074]">{r.slNo}</td><td className="whitespace-nowrap px-4 py-2.5 font-mono !text-xs">{r.requestId}</td><td className="px-4 py-2.5">{r.requesterName}</td><td className="px-4 py-2.5">{words(r.team)}</td><td className="whitespace-nowrap px-4 py-2.5">{r.createdOn}</td><td className="px-4 py-2.5 font-medium">{r.ticketTitle}</td><td className="px-4 py-2.5">{r.item}</td><td className="px-4 py-2.5">{r.pendingWith}</td>
                </tr>
              ))}
              {report.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-[#566074]">No open requests.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
