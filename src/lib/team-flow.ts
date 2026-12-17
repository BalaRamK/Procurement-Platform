import type { TeamName } from "@/types/db";

/**
 * Teams whose requests start at Finance approval, then CFO, CDO and on as usual. L1 and Department Head
 * approval are not part of their flow, and Finance always applies (not only when an item is missing from Zoho).
 */
export const FINANCE_FIRST_TEAMS: readonly TeamName[] = ["ADVANCED_PROCUREMENT"];

export function startsAtFinance(team: string | null | undefined) {
  return !!team && (FINANCE_FIRST_TEAMS as readonly string[]).includes(team);
}

/** Approval stages that never apply to a team, used to mark them as skipped in the progress stepper. */
export function skippedStatusesForTeam(team: string | null | undefined): string[] {
  return startsAtFinance(team) ? ["PENDING_L1_APPROVAL", "PENDING_FH_APPROVAL"] : [];
}
