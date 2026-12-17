import { queryOne } from "@/lib/db";
import { TEAM_NAMES, type TeamName } from "@/types/db";
import { FINANCE_FIRST_TEAMS, startsAtFinance } from "@/lib/team-flow";

/**
 * Where a submitted request starts, by team:
 *  - normally the L1 approver;
 *  - the Department Head for teams that have "skip L1" switched on (Admin > Approval routing);
 *  - Finance approval for teams whose flow skips L1 and the Department Head (FINANCE_FIRST_TEAMS).
 */
export { FINANCE_FIRST_TEAMS, startsAtFinance };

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
  status: "PENDING_L1_APPROVAL" | "PENDING_FH_APPROVAL" | "PENDING_FINANCE_APPROVAL";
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
 * (so a request can never be left with nobody to approve it). A Finance-first team needs an active Finance
 * approver and an active CFO; if either is missing the request is refused with a clear message rather than
 * left stuck part-way.
 */
export async function resolveFirstApprovalStage(team: string): Promise<FirstApprovalStage> {
  if (startsAtFinance(team)) {
    const [finance, cfo] = await Promise.all([
      queryOne<{ id: string }>(`SELECT id FROM users WHERE roles @> ARRAY['FINANCE_APPROVER']::"UserRole"[] AND status = true LIMIT 1`),
      queryOne<{ id: string }>(`SELECT id FROM users WHERE roles @> ARRAY['CFO']::"UserRole"[] AND status = true LIMIT 1`),
    ]);
    if (!finance) {
      throw approvalRoutingError("No active Finance approver is set up, so this request cannot be submitted yet. Please contact an administrator.");
    }
    if (!cfo) {
      throw approvalRoutingError("No active CFO is set up, so this request cannot be submitted yet. Please contact an administrator.");
    }
    return { status: "PENDING_FINANCE_APPROVAL", skippedL1: true };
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
