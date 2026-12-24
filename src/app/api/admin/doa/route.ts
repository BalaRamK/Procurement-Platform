import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { z } from "zod";
import { query, withTransaction } from "@/lib/db";
import { TEAM_NAMES } from "@/types/db";
import { refreshPendingAssignees } from "@/lib/doa/requests";
import { doaFailure, doaUser } from "@/lib/doa/http";

export const dynamic = "force-dynamic";

/** DoA settings for Super Admins: who holds each position, the amount limits, expense-head switches and exchange rates. */
export async function GET() {
  const { response } = await doaUser({ admin: true });
  if (response) return response;
  try {
    const [positions, holders, users, thresholds, heads, fx, history] = await Promise.all([
      query("SELECT code, label FROM doa_positions ORDER BY sort_order, code"),
      query(`SELECT h.id, h.position_code, h.is_alternate, h.scope_value AS team, u.name, u.email FROM doa_position_holders h JOIN users u ON u.id = h.user_id
             WHERE h.active ORDER BY h.is_alternate, h.created_at`),
      query("SELECT id, name, email FROM users WHERE status = true ORDER BY name NULLS LAST, email"),
      query("SELECT key, label, amount_inr::float8 AS amount_inr FROM doa_thresholds ORDER BY sort_order, key"),
      query(`SELECT code, label, legacy_l1_enabled, legacy_cdo_enabled, procurement_head_review FROM doa_expense_heads
             WHERE active ORDER BY sort_order, code`),
      query(`SELECT DISTINCT ON (currency) currency, rate_to_inr::float8 AS rate_to_inr FROM doa_fx_rates
             ORDER BY currency, effective_from DESC, created_at DESC`),
      query(`SELECT h.id, h.changed_at, COALESCE(u.name, h.actor_email) AS who, h.subject, h.old_value, h.new_value
             FROM settings_history h LEFT JOIN users u ON u.id = h.actor_id ORDER BY h.changed_at DESC LIMIT 100`),
    ]);
    return NextResponse.json({ positions, holders, users, thresholds, heads, fx, history });
  } catch (e) {
    return doaFailure(e);
  }
}

const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("addHolder"), position: z.string().min(1), userId: z.string().uuid(), alternate: z.boolean(), team: z.enum(TEAM_NAMES).nullable().default(null) }),
  z.object({ type: z.literal("removeHolder"), id: z.string().uuid() }),
  z.object({ type: z.literal("threshold"), key: z.string().min(1), amountInr: z.number().positive() }),
  z.object({ type: z.literal("head"), code: z.string().min(1), field: z.enum(["legacy_l1_enabled", "legacy_cdo_enabled", "procurement_head_review"]), value: z.boolean() }),
  z.object({ type: z.literal("fx"), currency: z.enum(["USD", "EUR"]), rate: z.number().positive() }),
]);

// one change, or everything the Save button collected: applied together or not at all
const body = z.union([action, z.object({ type: z.literal("save"), changes: z.array(action).min(1).max(500) })]);

type Actor = { id: string; email: string };
const rupees = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;
const yesNo = (v: boolean) => (v ? "On" : "Off");
const HEAD_SWITCH = { legacy_l1_enabled: "L1 manager step", legacy_cdo_enabled: "CDO step", procurement_head_review: "Procurement Head review" };

async function record(client: PoolClient, actor: Actor, subject: string, before: string | null, after: string | null) {
  if (before === after) return;
  await client.query("INSERT INTO settings_history (actor_id, actor_email, subject, old_value, new_value) VALUES ($1,$2,$3,$4,$5)", [actor.id, actor.email, subject, before, after]);
}

async function one<T>(client: PoolClient, sql: string, args: unknown[]) {
  return (await client.query(sql, args)).rows[0] as T | undefined;
}

const seat = (position: string, team: string | null) => `Approver: ${position}${team ? ` (${team.charAt(0) + team.slice(1).toLowerCase()})` : ""}`;

async function apply(client: PoolClient, a: z.infer<typeof action>, actor: Actor) {
  if (a.type === "addHolder") {
    const added = await client.query(
      `INSERT INTO doa_position_holders (position_code, user_id, is_alternate, scope_kind, scope_value)
       SELECT $1, $2::uuid, $3, CASE WHEN $4::text IS NULL THEN NULL ELSE 'TEAM' END, $4 WHERE NOT EXISTS
         (SELECT 1 FROM doa_position_holders WHERE position_code = $1 AND user_id = $2::uuid AND active AND scope_value IS NOT DISTINCT FROM $4)`,
      [a.position, a.userId, a.alternate, a.team]
    );
    if (added.rowCount) {
      const who = await one<{ position: string; person: string }>(client,
        "SELECT (SELECT label FROM doa_positions WHERE code = $1) AS position, (SELECT COALESCE(name, email) FROM users WHERE id = $2::uuid) AS person", [a.position, a.userId]);
      await record(client, actor, seat(who?.position ?? a.position, a.team), null, `${who?.person}${a.alternate ? " (alternate)" : ""}`);
    }
  } else if (a.type === "removeHolder") {
    const was = await one<{ position: string; team: string | null; person: string; alternate: boolean }>(client,
      `SELECT p.label AS position, h.scope_value AS team, COALESCE(u.name, u.email) AS person, h.is_alternate AS alternate
       FROM doa_position_holders h JOIN users u ON u.id = h.user_id JOIN doa_positions p ON p.code = h.position_code WHERE h.id = $1`, [a.id]);
    await client.query("DELETE FROM doa_position_holders WHERE id = $1", [a.id]);
    if (was) await record(client, actor, seat(was.position, was.team), `${was.person}${was.alternate ? " (alternate)" : ""}`, null);
  } else if (a.type === "threshold") {
    const was = await one<{ label: string; amount: string }>(client, "SELECT label, amount_inr::text AS amount FROM doa_thresholds WHERE key = $1", [a.key]);
    await client.query("UPDATE doa_thresholds SET amount_inr = $2 WHERE key = $1", [a.key, a.amountInr]);
    if (was) await record(client, actor, `Limit: ${was.label}`, rupees(Number(was.amount)), rupees(a.amountInr));
  } else if (a.type === "head") {
    // the column name comes from the fixed list above, never from free text
    const was = await one<{ label: string; value: boolean }>(client, `SELECT label, ${a.field} AS value FROM doa_expense_heads WHERE code = $1`, [a.code]);
    await client.query(`UPDATE doa_expense_heads SET ${a.field} = $2 WHERE code = $1`, [a.code, a.value]);
    if (was) await record(client, actor, `${was.label}: ${HEAD_SWITCH[a.field]}`, yesNo(was.value), yesNo(a.value));
  } else {
    const was = await one<{ rate: string }>(client,
      "SELECT rate_to_inr::float8::text AS rate FROM doa_fx_rates WHERE currency = $1 ORDER BY effective_from DESC, created_at DESC LIMIT 1", [a.currency]);
    await client.query("INSERT INTO doa_fx_rates (currency, rate_to_inr, effective_from) VALUES ($1,$2,current_date)", [a.currency, a.rate]);
    await record(client, actor, `Exchange rate: 1 ${a.currency} in rupees`, was ? String(Number(was.rate)) : null, String(a.rate));
  }
}

export async function POST(req: NextRequest) {
  const { user, response } = await doaUser({ admin: true });
  if (response) return response;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the values and try again." }, { status: 400 });
  const changes = parsed.data.type === "save" ? parsed.data.changes : [parsed.data];
  try {
    await withTransaction(async (client) => {
      for (const change of changes) await apply(client, change, user);
    });
    if (changes.some((c) => c.type === "addHolder" || c.type === "removeHolder")) await refreshPendingAssignees();
    return NextResponse.json({ ok: true });
  } catch (e) {
    return doaFailure(e);
  }
}
