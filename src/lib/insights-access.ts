import { queryOne } from "@/lib/db";
import { doaEnabled } from "@/lib/doa/enabled";

/** Super Admins always; with the new version on, also users a Super Admin has ticked in User access. */
export async function userHasInsightsAccess(userId: string | null | undefined, roles: readonly string[] | null | undefined): Promise<boolean> {
  if (roles?.includes("SUPER_ADMIN") || roles?.includes("AUDITOR")) return true;
  if (!userId || !doaEnabled()) return false;
  // read through to_jsonb so a database without the column simply means "no"
  const row = await queryOne<{ ok: string | null }>(`SELECT to_jsonb(u)->>'insights_access' AS ok FROM users u WHERE id = $1 AND status = true`, [userId]);
  return row?.ok === "true";
}
