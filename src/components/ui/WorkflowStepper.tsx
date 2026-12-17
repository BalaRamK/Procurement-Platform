import { skippedStatusesForTeam } from "@/lib/team-flow";

type Step = { key: string; label: string };

const STEPS: Step[] = [
  { key: "DRAFT", label: "Draft" },
  { key: "PENDING_L1_APPROVAL", label: "L1 Approval" },
  { key: "PENDING_FH_APPROVAL", label: "Dept Head" },
  { key: "PENDING_FINANCE_APPROVAL", label: "Finance Approval" },
  { key: "PENDING_CFO_APPROVAL", label: "CFO" },
  { key: "PENDING_CDO_APPROVAL", label: "CDO" },
  { key: "ASSIGNED_TO_PRODUCTION", label: "Production" },
  { key: "ORDER_PLACED", label: "Order Placed" },
  { key: "DELIVERED_TO_REQUESTER", label: "Delivered" },
  { key: "CONFIRMED_BY_REQUESTER", label: "Confirmed" },
  { key: "CLOSED", label: "Closed" },
];

export function WorkflowStepper({ status, teamName, skippedL1 = false }: { status: string; teamName?: string; skippedL1?: boolean }) {
  // Stages this request never goes through: L1 when it was skipped for this request/team, and every stage
  // before the CFO for teams whose flow starts there.
  const skippedKeys = new Set<string>(skippedStatusesForTeam(teamName));
  if (skippedL1) skippedKeys.add("PENDING_L1_APPROVAL");

  if (status === "REJECTED") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-red-200/50 bg-red-50/60 px-4 py-3 dark:border-red-800/40 dark:bg-red-950/30">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white">x</span>
        <span className="text-sm font-medium text-red-700 dark:text-red-300">Request rejected</span>
      </div>
    );
  }

  const activeIdx = STEPS.findIndex((step) => step.key === status);

  return (
    <nav aria-label="Request workflow progress">
      <ol className="grid gap-2">
        {STEPS.map((step, idx) => {
          const skipped = skippedKeys.has(step.key);
          const done = activeIdx > idx && !skipped;
          const active = activeIdx === idx;
          return (
            <li key={step.key} className="flex min-w-0 items-center gap-3">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors ${
                  done
                    ? "bg-primary-500 text-white"
                    : active
                      ? "bg-white text-primary-600 ring-2 ring-primary-500 dark:bg-slate-900 dark:text-primary-400"
                      : "bg-slate-200 text-slate-400 dark:bg-slate-700 dark:text-slate-500"
                }`}
                aria-current={active ? "step" : undefined}
              >
                {done ? "✓" : skipped ? "–" : idx + 1}
              </span>
              <span
                className={`min-w-0 text-sm font-medium ${
                  active
                    ? "text-primary-600 dark:text-primary-400"
                    : done
                      ? "text-slate-700 dark:text-slate-200"
                      : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {skipped ? `${step.label} (skipped)` : step.label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
