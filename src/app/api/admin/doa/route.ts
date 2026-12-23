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
    const [positions, holders, users, thresholds, heads, fx] = await Promise.all([
      query("SELECT code, label FROM doa_positions ORDER BY sort_order, code"),
      query(`SELECT h.id, h.position_code, h.is_alternate, h.scope_value AS team, u.name, u.email FROM doa_position_holders h JOIN users u ON u.id = h.user_id
             WHERE h.active ORDER BY h.is_alternate, h.created_at`),
      query("SELECT id, name, email FROM users WHERE status = true ORDER BY name NULLS LAST, email"),
      query("SELECT key, label, amount_inr::float8 AS amount_inr FROM doa_thresholds ORDER BY sort_order, key"),
      query(`SELECT code, label, legacy_l1_enabled, legacy_cdo_enabled, procurement_head_review FROM doa_expense_heads
             WHERE active ORDER BY sort_order, code`),
      query(`SELECT DISTINCT ON (currency) currency, rate_to_inr::float8 AS rate_to_inr FROM doa_fx_rates
             ORDER BY currency, effective_from DESC, created_at DESC`),
    ]);
    return NextResponse.json({ positions, holders, users, thresholds, heads, fx });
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

async function apply(client: PoolClient, a: z.infer<typeof action>) {
  if (a.type === "addHolder") {
    await client.query(
      `INSERT INTO doa_position_holders (position_code, user_id, is_alternate, scope_kind, scope_value)
       SELECT $1, $2::uuid, $3, CASE WHEN $4::text IS NULL THEN NULL ELSE 'TEAM' END, $4 WHERE NOT EXISTS
         (SELECT 1 FROM doa_position_holders WHERE position_code = $1 AND user_id = $2::uuid AND active AND scope_value IS NOT DISTINCT FROM $4)`,
      [a.position, a.userId, a.alternate, a.team]
    );
  } else if (a.type === "removeHolder") {
    await client.query("DELETE FROM doa_position_holders WHERE id = $1", [a.id]);
  } else if (a.type === "threshold") {
    await client.query("UPDATE doa_thresholds SET amount_inr = $2 WHERE key = $1", [a.key, a.amountInr]);
  } else if (a.type === "head") {
    // the column name comes from the fixed list above, never from free text
    await client.query(`UPDATE doa_expense_heads SET ${a.field} = $2 WHERE code = $1`, [a.code, a.value]);
  } else {
    await client.query("INSERT INTO doa_fx_rates (currency, rate_to_inr, effective_from) VALUES ($1,$2,current_date)", [a.currency, a.rate]);
  }
}

export async function POST(req: NextRequest) {
  const { response } = await doaUser({ admin: true });
  if (response) return response;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the values and try again." }, { status: 400 });
  const changes = parsed.data.type === "save" ? parsed.data.changes : [parsed.data];
  try {
    await withTransaction(async (client) => {
      for (const change of changes) await apply(client, change);
    });
    if (changes.some((c) => c.type === "addHolder" || c.type === "removeHolder")) await refreshPendingAssignees();
    return NextResponse.json({ ok: true });
  } catch (e) {
    return doaFailure(e);
  }
}
