import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { asRolesArray } from "@/types/db";
import { testLoginDomain, testLoginEnabled } from "@/lib/test-login";

export const dynamic = "force-dynamic";

/**
 * GET /api/test-login/personas: the fake test users shown on the test site's sign-in page.
 * Does not exist (404) unless test sign-in is on, which only happens on the test site. Lists only addresses in the test domain.
 */
export async function GET() {
  if (!testLoginEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const users = await query<{ id: string; email: string; name: string | null; roles: unknown; team: string | null }>(
    `SELECT id, email, name, roles, team FROM users WHERE status = true AND lower(email) LIKE $1 ORDER BY name NULLS LAST, email`,
    [`%@${testLoginDomain()}`]
  );

  // Which approver positions each persona holds, so testers know who is who (skipped if the DoA tables are not there yet).
  const positionsByUser: Record<string, string[]> = {};
  try {
    const held = await query<{ userId: string; label: string }>(
      `SELECT h.user_id, p.label FROM doa_position_holders h JOIN doa_positions p ON p.code = h.position_code
       WHERE h.active ORDER BY p.sort_order`
    );
    for (const row of held) (positionsByUser[row.userId] = positionsByUser[row.userId] ?? []).push(row.label);
  } catch {
    // DoA tables not created yet
  }

  return NextResponse.json(
    users.map((u) => ({
      email: u.email,
      name: u.name ?? u.email,
      roles: asRolesArray(u.roles),
      team: u.team,
      positions: positionsByUser[u.id] ?? [],
    }))
  );
}
