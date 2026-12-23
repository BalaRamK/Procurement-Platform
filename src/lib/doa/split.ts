/**
 * "Possible split purchase": other recent requests for the same item or supplier which, added to this one, cross a limit
 * that each stays under. A flag for approvers only; it never changes the route.
 */
export type SplitCandidate = { id: string; requestId: string | null; amountInr: number; items: string[] };
export type SplitFlag = { limitLabel: string; combinedInr: number; requests: { id: string; requestId: string | null; amountInr: number }[] };

export const SPLIT_WINDOW_DAYS = 90;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function splitFlag(
  amountInr: number,
  itemKeys: string[],
  others: SplitCandidate[],
  thresholds: { label: string; amountInr: number }[]
): SplitFlag | null {
  const keys = itemKeys.map(norm).filter(Boolean);
  const similar = others.filter((o) => o.items.map(norm).some((k) => keys.indexOf(k) >= 0));
  if (similar.length === 0) return null;
  const combined = similar.reduce((sum, o) => sum + o.amountInr, amountInr);
  const largest = Math.max(amountInr, ...similar.map((o) => o.amountInr));
  const crossed = thresholds
    .filter((t) => combined > t.amountInr && largest <= t.amountInr)
    .sort((a, b) => b.amountInr - a.amountInr)[0];
  if (!crossed) return null;
  return {
    limitLabel: crossed.label,
    combinedInr: combined,
    requests: similar.map((o) => ({ id: o.id, requestId: o.requestId, amountInr: o.amountInr })),
  };
}
