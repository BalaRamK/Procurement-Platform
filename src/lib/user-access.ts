/** Guards and history for changes to who can do what. */
import { query, queryOne } from "@/lib/db";
import { ROLE_LABELS } from "@/lib/constants";
import { doaEnabled } from "@/lib/doa/enabled";
import { asRolesArray } from "@/types/db";

export const LAST_ADMIN_MESSAGE = "This would leave nobody as an administrator. Make someone else an administrator first.";

/** True when taking admin rights from these accounts would leave no active Super Admin. */
export async function removesLastAdmin(userIds: string[]) {
  if (userIds.length === 0) return false;
  const row = await queryOne<{ losing: number; remaining: number }>(
    `SELECT count(*) FILTER (WHERE id = ANY($1::uuid[]))::int AS losing, count(*) FILTER (WHERE NOT id = ANY($1::uuid[]))::int AS remaining
     FROM users WHERE status = true AND roles @> ARRAY['SUPER_ADMIN']::"UserRole"[]`,
    [userIds]
  );
  return !!row && row.losing > 0 && row.remaining === 0;
}

export type Access = { email: string; text: string };

/** One account's access in words, for the change history. */
export async function describeAccess(userId: string): Promise<Access | null> {
  if (!doaEnabled()) return null;
  // read through to_jsonb so a database without an optional column simply leaves it out
  const u = await queryOne<{ email: string; profileName: string; roles: unknown; team: string | null; status: boolean; production: string | null; insights: string | null; positions: string | null }>(
    `SELECT email, profile_name, roles, team, status, to_jsonb(u)->>'production_status_access' AS production, to_jsonb(u)->>'insights_access' AS insights,
       (SELECT string_agg(p.label || CASE WHEN h.is_alternate THEN ' (alternate)' ELSE '' END, ', ' ORDER BY p.sort_order)
          FROM doa_position_holders h JOIN doa_positions p ON p.code = h.position_code WHERE h.user_id = u.id) AS positions
     FROM users u WHERE id = $1`,
    [userId]
  );
  if (!u) return null;
  const parts = [
    asRolesArray(u.roles).map((r) => ROLE_LABELS[r]).join(", "),
    u.team ? `team ${u.team.charAt(0) + u.team.slice(1).toLowerCase().replace(/_/g, " ")}` : null,
    u.status ? null : "disabled",
    u.production === "true" ? "Production Status page" : null,
    u.insights === "true" ? "Insights" : null,
    u.positions ? `approves as ${u.positions}` : null,
  ];
  return { email: u.profileName === "Default" ? u.email : `${u.email} (${u.profileName})`, text: parts.filter(Boolean).join("; ") };
}

/** Adds a line to the change history. A null side means the account was added or deleted. */
export async function recordAccessChange(actor: { id?: string | null; email?: string | null }, before: Access | null, after: Access | null) {
  if (!doaEnabled() || (!before && !after)) return;
  if (before?.email === after?.email && before?.text === after?.text) return;
  const renamed = before && after && before.email !== after.email;
  await query("INSERT INTO settings_history (actor_id, actor_email, subject, old_value, new_value) VALUES ($1,$2,$3,$4,$5)", [
    actor.id ?? null, actor.email ?? "unknown", `User access: ${(after ?? before)!.email}`,
    before ? (renamed ? `${before.email}; ${before.text}` : before.text) : null,
    after ? (renamed ? `${after.email}; ${after.text}` : after.text) : null,
  ]);
}
