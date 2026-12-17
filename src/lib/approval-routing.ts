import { queryOne } from "@/lib/db";
import { TEAM_NAMES, type TeamName } from "@/types/db";
import { DIRECT_TO_CFO_TEAMS, startsAtCfo } from "@/lib/team-flow";

/**
 * Where a submitted request starts, by team:
 *  - normally the L1 approver;
 *  - the Department Head for teams that have "skip L1" switched on (Admin > Approval routing);
 *  - the CFO for teams whose flow skips L1, Department Head and Finance (DIRECT_TO_CFO_TEAMS).
 */

export { DIRECT_TO_CFO_TEAMS, startsAtCfo };

/** Per-team option to skip L1. Stored in app_settings as a comma-separated list of team names. */
export const SKIP_L1_SETTING_KEY = "skip_l1_teams";

export function parseSkipL1Teams(value: string | null | undefined): TeamName[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter((item): item is TeamName => (TEAM_NAMES as readonly string[]).includes(item));
}

export async function getSkipL1Teams(): Promise<TeamName[]> {
  try {
    const row = await queryOne<{ value: string | null }>(`SELECT value FROM app_settings WHERE key = $1`, [SKIP_L1_SETTING_KEY]);
    return parseSkipL1Teams(row?.value);
  } catch {
    return [];
  }
}

export type FirstApprovalStage = {
  status: "PENDING_L1_APPROVAL" | "PENDING_FH_APPROVAL" | "PENDING_CFO_APPROVAL";
  /** True when the request starts later than the L1 stage. */
  skippedL1: boolean;
};

/** An error whose message is safe to show to the user (the API returns it as a 400). */
export function approvalRoutingError(message: string) {
  return Object.assign(new Error(message), { isApprovalRoutingError: true as const });
}

export function isApprovalRoutingError(e: unknown): e is Error {
  return e instanceof Error && (e as { isApprovalRoutingError?: boolean }).isApprovalRoutingError === true;
}

/**
 * Decides the first approval stage. L1 is skipped for a team only when an active Department Head exists
 * (so a request can never be left with nobody to approve it). A CFO-first team needs an active CFO; without
 * one the request is refused with a clear message rather than left stuck.
 */
export async function resolveFirstApprovalStage(team: string): Promise<FirstApprovalStage> {
  if (startsAtCfo(team)) {
    const cfo = await queryOne<{ id: string }>(
      `SELECT id FROM users WHERE roles @> ARRAY['CFO']::"UserRole"[] AND status = true LIMIT 1`
    );
    if (!cfo) {
      throw approvalRoutingError("No active CFO is set up, so this request cannot be submitted yet. Please contact an administrator.");
    }
    return { status: "PENDING_CFO_APPROVAL", skippedL1: true };
  }

  const skipTeams = await getSkipL1Teams();
  if (skipTeams.includes(team as TeamName)) {
    const deptHead = await queryOne<{ id: string }>(
      `SELECT id FROM users WHERE roles @> ARRAY['FUNCTIONAL_HEAD']::"UserRole"[] AND team = $1 AND status = true LIMIT 1`,
      [team]
    );
    if (deptHead) return { status: "PENDING_FH_APPROVAL", skippedL1: true };
  }
  return { status: "PENDING_L1_APPROVAL", skippedL1: false };
}
