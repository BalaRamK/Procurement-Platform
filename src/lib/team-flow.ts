import type { TeamName } from "@/types/db";

/** Teams whose requests go straight to the CFO, then CDO and on as usual (L1, Department Head and Finance are skipped). */
export const DIRECT_TO_CFO_TEAMS: readonly TeamName[] = ["ADVANCED_PROCUREMENT"];

export function startsAtCfo(team: string | null | undefined) {
  return !!team && (DIRECT_TO_CFO_TEAMS as readonly string[]).includes(team);
}

/** Approval stages that never apply to a team, used to mark them as skipped in the progress stepper. */
export function skippedStatusesForTeam(team: string | null | undefined): string[] {
  return startsAtCfo(team) ? ["PENDING_L1_APPROVAL", "PENDING_FH_APPROVAL", "PENDING_FINANCE_APPROVAL"] : [];
}
