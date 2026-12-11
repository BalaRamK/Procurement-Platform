import { queryOne } from "@/lib/db";
import { TEAM_NAMES, type TeamName } from "@/types/db";

/**
 * Per-team option to skip the L1 approval stage: new and re-raised requests for those teams go straight
 * to the Department Head. Stored in app_settings as a comma-separated list of team names.
 */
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
  status: "PENDING_L1_APPROVAL" | "PENDING_FH_APPROVAL";
  skippedL1: boolean;
};

/**
 * Where a submitted request starts. L1 is skipped only when the team has the option on AND an active
 * Department Head exists for it, so a request can never be left with nobody to approve it.
 */
export async function resolveFirstApprovalStage(team: string): Promise<FirstApprovalStage> {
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
