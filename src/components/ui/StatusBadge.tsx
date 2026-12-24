"use client";

import { STATUS_LABELS } from "@/lib/constants";

const STATUS_STYLES: Record<string, string> = {
  DRAFT: "bg-slate-400/20 text-slate-700 border-slate-300/40 dark:bg-slate-500/25 dark:text-slate-200 dark:border-slate-400/40",
  PENDING_FH_APPROVAL: "bg-amber-400/20 text-amber-800 border-amber-400/30 dark:bg-amber-500/25 dark:text-amber-200 dark:border-amber-400/40",
  PENDING_L1_APPROVAL: "bg-amber-400/20 text-amber-800 border-amber-400/30 dark:bg-amber-500/25 dark:text-amber-200 dark:border-amber-400/40",
  PENDING_FINANCE_APPROVAL: "bg-amber-400/20 text-amber-800 border-amber-400/30 dark:bg-amber-500/25 dark:text-amber-200 dark:border-amber-400/40",
  PENDING_CFO_APPROVAL: "bg-amber-400/20 text-amber-800 border-amber-400/30 dark:bg-amber-500/25 dark:text-amber-200 dark:border-amber-400/40",
  PENDING_CDO_APPROVAL: "bg-amber-400/20 text-amber-800 border-amber-400/30 dark:bg-amber-500/25 dark:text-amber-200 dark:border-amber-400/40",
  ASSIGNED_TO_PRODUCTION: "bg-primary-400/20 text-primary-800 border-primary-400/30 dark:bg-sky-500/25 dark:text-sky-200 dark:border-sky-400/40",
  ORDER_PLACED: "bg-indigo-400/20 text-indigo-800 border-indigo-400/30 dark:bg-indigo-500/25 dark:text-indigo-200 dark:border-indigo-400/40",
  DELIVERED_TO_REQUESTER: "bg-blue-400/20 text-blue-800 border-blue-400/30 dark:bg-sky-500/25 dark:text-sky-200 dark:border-sky-400/40",
  CONFIRMED_BY_REQUESTER: "bg-emerald-400/20 text-emerald-800 border-emerald-400/30 dark:bg-emerald-500/25 dark:text-emerald-200 dark:border-emerald-400/40",
  CLOSED: "bg-slate-400/15 text-slate-600 border-slate-300/30 dark:bg-slate-500/20 dark:text-slate-300 dark:border-slate-400/30",
  PENDING_DOA_APPROVAL: "bg-amber-400/20 text-amber-800 border-amber-400/30 dark:bg-amber-500/25 dark:text-amber-200 dark:border-amber-400/40",
  RETURNED_FOR_DETAILS: "bg-orange-400/20 text-orange-800 border-orange-400/30 dark:bg-orange-500/25 dark:text-orange-200 dark:border-orange-400/40",
  REJECTED: "bg-red-400/20 text-red-800 border-red-400/30 dark:bg-red-500/25 dark:text-red-200 dark:border-red-400/40",
};

// Non-color indicator for WCAG AA compliance
const STATUS_ICON: Record<string, string> = {
  DRAFT: "○",
  PENDING_FH_APPROVAL: "⏳",
  PENDING_L1_APPROVAL: "⏳",
  PENDING_FINANCE_APPROVAL: "⏳",
  PENDING_CFO_APPROVAL: "⏳",
  PENDING_CDO_APPROVAL: "⏳",
  ASSIGNED_TO_PRODUCTION: "→",
  ORDER_PLACED: "→",
  DELIVERED_TO_REQUESTER: "→",
  CONFIRMED_BY_REQUESTER: "✓",
  CLOSED: "✓",
  REJECTED: "✕",
  PENDING_DOA_APPROVAL: "⏳",
  RETURNED_FOR_DETAILS: "↩",
};

// The new design: one flat chip with a dot, coloured by what the status means.
const TONE: Record<string, [string, string]> = {
  grey: ["bg-[#ECEEF2] text-[#566074]", "bg-[#8A91A0]"],
  amber: ["bg-[#FFF3DB] text-[#8A5300]", "bg-[#D98A00]"],
  blue: ["bg-[#E8EEFC] text-[#1E4FBF]", "bg-[#1E4FBF]"],
  green: ["bg-[#E1F4E8] text-[#17663A]", "bg-[#17663A]"],
  red: ["bg-[#FEE8E6] text-[#B42318]", "bg-[#B42318]"],
  orange: ["bg-[#FFEDE6] text-[#A8351A]", "bg-[#F76641]"],
};
const STATUS_TONE: Record<string, string> = {
  DRAFT: "grey", CLOSED: "grey", RETURNED_FOR_DETAILS: "orange", REJECTED: "red", WITHDRAWN: "grey", ASSIGNED_TO_PRODUCTION: "blue", ORDER_PLACED: "blue",
  DELIVERED_TO_REQUESTER: "orange", CONFIRMED_BY_REQUESTER: "green",
};

/** The words the new version uses for each status. */
const PLAIN: Record<string, string> = {
  DRAFT: "Draft", PENDING_DOA_APPROVAL: "Waiting for approval", RETURNED_FOR_DETAILS: "Sent back",
  ASSIGNED_TO_PRODUCTION: "To be ordered", ORDER_PLACED: "Ordered", DELIVERED_TO_REQUESTER: "Delivered",
};

export const plainStatus = (status: string) => PLAIN[status] ?? STATUS_LABELS[status] ?? status;

export function Chip({ tone, children }: { tone: string; children: React.ReactNode }) {
  const [chip, dot] = TONE[tone] ?? TONE.grey;
  return <span className={`inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[12.5px] font-medium ${chip}`}><span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dot}`} />{children}</span>;
}

export function StatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  if (process.env.NEXT_PUBLIC_DOA_ENABLED === "true") {
    return <Chip tone={STATUS_TONE[status] ?? (status.startsWith("PENDING_") ? "amber" : "grey")}>{label ?? plainStatus(status)}</Chip>;
  }
  const className = STATUS_STYLES[status] ?? "bg-slate-400/20 text-slate-700 border-slate-300/40 dark:bg-slate-500/25 dark:text-slate-200 dark:border-slate-400/40";
  const displayLabel = label ?? STATUS_LABELS[status] ?? status;
  const icon = STATUS_ICON[status];
  return (
    <span
      className={`glass-panel inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium ${className}`}
      aria-label={displayLabel}
    >
      {icon && <span aria-hidden="true" className="text-[10px]">{icon}</span>}
      {displayLabel}
    </span>
  );
}
