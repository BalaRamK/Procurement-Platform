import { doaEnabled } from "@/lib/doa/enabled";
import { refreshPendingAssignees } from "@/lib/doa/requests";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import type { UserRole, TeamName } from "@/types/db";
import { USER_ROLES, TEAM_NAMES } from "@/types/db";
import { z } from "zod";
import { describeAccess, LAST_ADMIN_MESSAGE, recordAccessChange, removesLastAdmin } from "@/lib/user-access";
import { ensureProductionStatusAccessColumn } from "@/lib/production-status-access";

const ROLES_REQUIRING_TEAM: UserRole[] = ["REQUESTER", "VERTICAL_OWNER", "FUNCTIONAL_HEAD", "L1_APPROVER"];
const ROLES_WITHOUT_TEAM: UserRole[] = ["FINANCE_APPROVER", "CFO", "CDO", "PRODUCTION", "SUPER_ADMIN", "AUDITOR"];

function validateRoleTeamCombination(roles: string[], team: string | null | undefined): string | null {
  const needsTeam = roles.some((r) => ROLES_REQUIRING_TEAM.includes(r as UserRole));
  const noTeam = roles.every((r) => ROLES_WITHOUT_TEAM.includes(r as UserRole));
  if (needsTeam && !team) {
    return "Requester, Vertical Owner, L1 Approver, and Department Head roles require a vertical assignment";
  }
  if (noTeam && team) {
    return "Finance Approval, CFO, CDO, Production, and Super Admin roles should not have a team assignment";
  }
  return null;
}

const createSchema = z.object({
  email: z.string().email(),
  profileName: z.string().min(1).max(100).optional(),
  name: z.string().optional(),
  roles: z.array(z.enum(USER_ROLES)).min(1),
  team: z.enum(TEAM_NAMES).nullable().optional(),
  productionStatusAccess: z.boolean().optional(),
});

const bulkCreateSchema = z.object({
  emails: z.array(z.string().email()).min(1).max(200),
  roles: z.array(z.enum(USER_ROLES)).min(1),
  team: z.enum(TEAM_NAMES).nullable().optional(),
  productionStatusAccess: z.boolean().optional(),
});

const patchSchema = z.object({
  userId: z.string().uuid(),
  email: z.string().email().optional(),
  name: z.string().nullable().optional(),
  roles: z.union([z.array(z.enum(USER_ROLES)).min(1), z.enum(USER_ROLES)]).optional().transform((v) => (Array.isArray(v) ? v : v ? [v] : undefined)),
  team: z.union([z.enum(TEAM_NAMES), z.literal(""), z.null()]).optional().transform((v) => (v === "" ? null : v ?? undefined)),
  status: z.boolean().optional(),
  productionStatusAccess: z.boolean().optional(),
  insightsAccess: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !session.user.roles?.includes("SUPER_ADMIN")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  await ensureProductionStatusAccessColumn();

  const bulkParsed = bulkCreateSchema.safeParse(body);
  if (bulkParsed.success) {
    const { emails, roles, team, productionStatusAccess } = bulkParsed.data;
    const roleTeamError = validateRoleTeamCombination(roles, team);
    if (roleTeamError) return NextResponse.json({ error: roleTeamError }, { status: 400 });
    // check everyone first, so nothing is half applied
    if (!roles.includes("SUPER_ADMIN")) {
      const rewritten = await query<{ id: string }>("SELECT id FROM users WHERE email = ANY($1::text[]) AND profile_name = 'Default'", [emails.map((e) => e.trim().toLowerCase())]);
      if (await removesLastAdmin(rewritten.map((u) => u.id))) return NextResponse.json({ error: LAST_ADMIN_MESSAGE }, { status: 400 });
    }
    const results: { email: string; created: boolean; updated: boolean }[] = [];
    for (const raw of emails) {
      const normalizedEmail = raw.trim().toLowerCase();
      const existing = await queryOne<{ id: string }>("SELECT id FROM users WHERE email = $1 AND profile_name = 'Default'", [normalizedEmail]);
      const before = existing ? await describeAccess(existing.id) : null;
      if (existing) {
        await query(
          "UPDATE users SET roles = $1, team = $2, status = true, updated_at = now() WHERE id = $3",
          [roles, team ?? null, existing.id]
        );
        results.push({ email: normalizedEmail, created: false, updated: true });
      } else {
        await query(
          `INSERT INTO users (email, profile_name, name, roles, team, status) VALUES ($1, 'Default', NULL, $2, $3, true)`,
          [normalizedEmail, roles, team ?? null]
        );
        results.push({ email: normalizedEmail, created: true, updated: false });
      }
      if (productionStatusAccess !== undefined) {
        await query(
          "UPDATE users SET production_status_access = $1 WHERE email = $2 AND profile_name = 'Default'",
          [productionStatusAccess, normalizedEmail]
        );
      }
      const now = await queryOne<{ id: string }>("SELECT id FROM users WHERE email = $1 AND profile_name = 'Default'", [normalizedEmail]);
      if (now) await recordAccessChange(session.user, before, await describeAccess(now.id));
    }
    return NextResponse.json({ ok: true, bulk: true, results });
  }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { email, profileName, name, roles, team, productionStatusAccess } = parsed.data;
  const roleTeamError = validateRoleTeamCombination(roles, team);
  if (roleTeamError) return NextResponse.json({ error: roleTeamError }, { status: 400 });
  const normalizedEmail = email.trim().toLowerCase();
  const profile = (profileName ?? "Default").trim() || "Default";

  const existing = await queryOne<{ id: string; name: string | null; team: string | null }>(
    "SELECT id, name, team FROM users WHERE email = $1 AND profile_name = $2",
    [normalizedEmail, profile]
  );
  if (existing) {
    if (!roles.includes("SUPER_ADMIN") && (await removesLastAdmin([existing.id]))) return NextResponse.json({ error: LAST_ADMIN_MESSAGE }, { status: 400 });
    const before = await describeAccess(existing.id);
    await query(
      "UPDATE users SET name = COALESCE($1, name), roles = $2, team = $3, status = true, updated_at = now() WHERE id = $4",
      [name ?? existing.name, roles, team ?? existing.team, existing.id]
    );
    if (productionStatusAccess !== undefined) {
      await query("UPDATE users SET production_status_access = $1 WHERE id = $2", [productionStatusAccess, existing.id]);
    }
    await recordAccessChange(session.user, before, await describeAccess(existing.id));
    return NextResponse.json({ ok: true, user: { ...existing, roles, team, profileName: profile }, updated: true });
  }

  const rows = await query<{ id: string; email: string; name: string | null; roles: string[]; team: string | null }>(
    `INSERT INTO users (email, profile_name, name, roles, team, status) VALUES ($1, $2, $3, $4, $5, true) RETURNING id, email, name, roles, team`,
    [normalizedEmail, profile, name ?? null, roles, team ?? null]
  );
  const user = rows[0];
  if (!user) return NextResponse.json({ error: "Insert failed" }, { status: 500 });
  if (productionStatusAccess !== undefined) {
    await query("UPDATE users SET production_status_access = $1 WHERE id = $2", [productionStatusAccess, user.id]);
  }
  await recordAccessChange(session.user, null, await describeAccess(user.id));
  return NextResponse.json({ ok: true, user: { ...user, profileName: profile } });
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !session.user.roles?.includes("SUPER_ADMIN")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { userId, email, name, roles, team, status, productionStatusAccess, insightsAccess } = parsed.data;
  if (productionStatusAccess !== undefined) await ensureProductionStatusAccessColumn();

  // Validate role/team combination when either is changing
  if (roles !== undefined || team !== undefined) {
    const current = await queryOne<{ roles: string[]; team: string | null }>(
      "SELECT roles, team FROM users WHERE id = $1",
      [userId]
    );
    if (!current) return NextResponse.json({ error: "User not found" }, { status: 404 });
    const effectiveRoles = roles ?? current.roles;
    const effectiveTeam = team !== undefined ? team : current.team;
    const roleTeamError = validateRoleTeamCombination(effectiveRoles, effectiveTeam);
    if (roleTeamError) return NextResponse.json({ error: roleTeamError }, { status: 400 });
  }

  const losesAdmin = status === false || (roles !== undefined && !roles.includes("SUPER_ADMIN"));
  if (losesAdmin && (await removesLastAdmin([userId]))) return NextResponse.json({ error: LAST_ADMIN_MESSAGE }, { status: 400 });

  const update: string[] = [];
  const params: unknown[] = [];
  let i = 1;

  if (email !== undefined) {
    const normalized = email.trim().toLowerCase();
    const taken = await queryOne<{ id: string }>(
      "SELECT u.id FROM users u WHERE u.email = $1 AND u.id != $2 AND u.profile_name = (SELECT profile_name FROM users WHERE id = $2)",
      [normalized, userId]
    );
    if (taken) {
      return NextResponse.json({ error: "This email is already in use for this profile" }, { status: 400 });
    }
    update.push(`email = $${i++}`);
    params.push(normalized);
  }
  if (name !== undefined) {
    update.push(`name = $${i++}`);
    params.push(name || null);
  }
  if (roles !== undefined) {
    update.push(`roles = $${i++}`);
    params.push(roles);
  }
  if (team !== undefined) {
    update.push(`team = $${i++}`);
    params.push(team);
  }
  if (status !== undefined) {
    update.push(`status = $${i++}`);
    params.push(status);
  }
  if (productionStatusAccess !== undefined) {
    update.push(`production_status_access = $${i++}`);
    params.push(productionStatusAccess);
  }

  if (insightsAccess !== undefined && doaEnabled()) {
    update.push(`insights_access = $${i++}`);
    params.push(insightsAccess);
  }

  if (update.length === 0) {
    return NextResponse.json({ error: "No updates" }, { status: 400 });
  }

  update.push("updated_at = now()");
  params.push(userId);
  const before = await describeAccess(userId);
  await query(`UPDATE users SET ${update.join(", ")} WHERE id = $${i}`, params);
  if (status !== undefined && doaEnabled()) await refreshPendingAssignees();
  await recordAccessChange(session.user, before, await describeAccess(userId));
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !session.user.roles?.includes("SUPER_ADMIN")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const userId = searchParams.get("userId");
  if (!userId) {
    return NextResponse.json({ error: "userId required" }, { status: 400 });
  }

  if (session.user.id === userId) {
    return NextResponse.json({ error: "Cannot delete your own account" }, { status: 400 });
  }

  const usage = await queryOne<{
    ticketCount: number;
    approvalCount: number;
    notificationCount: number;
    commentCount: number;
  }>(
    `SELECT
       (SELECT COUNT(*)::int FROM tickets WHERE requester_id = $1) AS "ticketCount",
       (SELECT COUNT(*)::int FROM approval_logs WHERE user_id = $1) AS "approvalCount",
       (SELECT COUNT(*)::int FROM notifications WHERE recipient = (SELECT email FROM users WHERE id = $1)) AS "notificationCount",
       (SELECT COUNT(*)::int FROM comments WHERE user_id = $1) AS "commentCount"`,
    [userId]
  );
  const hasHistory =
    (usage?.ticketCount ?? 0) > 0 ||
    (usage?.approvalCount ?? 0) > 0 ||
    (usage?.notificationCount ?? 0) > 0 ||
    (usage?.commentCount ?? 0) > 0;
  if (hasHistory) {
    return NextResponse.json(
      {
        error: "This user cannot be deleted because request history is attached. Disable the account instead to preserve audit history.",
      },
      { status: 400 }
    );
  }

  const before = await describeAccess(userId);
  await query("DELETE FROM users WHERE id = $1", [userId]);
  // waiting steps must not stay with someone who no longer exists
  if (doaEnabled()) await refreshPendingAssignees();
  await recordAccessChange(session.user, before, null);
  return NextResponse.json({ ok: true, deleted: true });
}
