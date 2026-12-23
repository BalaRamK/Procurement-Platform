/** Small shared pieces of the new design. No hooks, so both server and client components can use them. */

export function initials(name: string | null | undefined) {
  const words = (name ?? "").replace(/@.*|\(.*?\)/g, "").split(/[\s._/&,-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}

export function Avatar({ name, size = 22 }: { name: string | null | undefined; size?: number }) {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-md bg-[#E4E6EC] font-semibold text-[#2B2F3A]" style={{ width: size, height: size, fontSize: Math.round(size * 0.41) }}>
      {initials(name)}
    </span>
  );
}

const SYMBOL: Record<string, string> = { INR: "₹", USD: "$", EUR: "€" };
export function money(amount: number | null | undefined, currency = "INR") {
  if (amount == null || !Number.isFinite(Number(amount))) return "No amount";
  return `${SYMBOL[currency] ?? `${currency} `}${Number(amount).toLocaleString(currency === "INR" ? "en-IN" : "en-US", { maximumFractionDigits: currency === "INR" ? 0 : 2 })}`;
}

const IST = "Asia/Kolkata";
export const shortDate = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: IST }) : "");
export const longDate = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: IST }) : "Not set");
export const dateTime = (d: Date | string) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: IST });

export const words = (value: string | null | undefined) => {
  const text = (value ?? "").replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Approver names are set in full in the settings ("FC (Finance Controller)"); chips and the route use the short form. */
export const shortStep = (label: string) => label.replace(/ \([^)]*\)/g, "").replace("CXO of the requesting department", "Department CXO");

/** A request waiting longer than this is shown as overdue. */
export const OVERDUE_DAYS = 2;
export const isWaiting = (status: string) => status.startsWith("PENDING_");

export function AgeChip({ status, days, step }: { status: string; days: number; step?: string | null }) {
  if (!isWaiting(status)) return null;
  const late = days > OVERDUE_DAYS;
  return (
    <span title={step ? shortStep(step) : undefined} className={`max-w-[190px] truncate rounded px-1.5 py-0.5 font-mono text-[11.5px] ${late ? "bg-[#FEE8E6] text-[#B42318]" : "bg-[#ECEEF2] text-[#566074]"}`}>
      {days < 1 ? "Today" : `${days}d`}{step ? ` at ${shortStep(step)}` : ""}
    </span>
  );
}

export function Icon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={ICONS[name]} />
    </svg>
  );
}
const ICONS = {
  check: "M3 8.5l3.2 3L13 4.5",
  plus: "M8 3v10M3 8h10",
  search: "M7 12A5 5 0 107 2a5 5 0 000 10zM10.7 10.7L14 14",
  bell: "M4 6.5a4 4 0 018 0c0 3.5 1.5 4.5 1.5 4.5h-11S4 10 4 6.5zM6.5 13.5a1.6 1.6 0 003 0",
  menu: "M2 4h12M2 8h12M2 12h12",
  close: "M4 4l8 8M12 4l-8 8",
  file: "M4 1.5h5l3 3v10H4zM9 1.5v3h3",
  back: "M10 3L5 8l5 5",
  next: "M6 3l5 5-5 5",
};
