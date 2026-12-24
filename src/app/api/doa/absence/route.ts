import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { doaFailure, doaUser } from "@/lib/doa/http";
import { sendDueAwayNotices } from "@/lib/doa/notify";

export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** A person's own away dates, and who is told in their place for each position they mainly hold. */
export async function GET() {
  const { user, response } = await doaUser();
  if (response) return response;
  try {
    const [absences, cover] = await Promise.all([
      query(`SELECT id, from_date::text AS from_date, to_date::text AS to_date FROM doa_absences
             WHERE user_id = $1 AND to_date >= current_date ORDER BY from_date`, [user.id]),
      query(
        `SELECT p.label AS position, mine.scope_value AS team,
                string_agg(DISTINCT COALESCE(u.name, u.email), ', ') AS alternates
           FROM doa_position_holders mine
           JOIN doa_positions p ON p.code = mine.position_code
           LEFT JOIN doa_position_holders other ON other.position_code = mine.position_code AND other.is_alternate AND other.active
             AND other.scope_value IS NOT DISTINCT FROM mine.scope_value AND other.user_id <> mine.user_id
           LEFT JOIN users u ON u.id = other.user_id AND u.status = true
          WHERE mine.user_id = $1 AND mine.active AND NOT mine.is_alternate
          GROUP BY p.label, mine.scope_value
          ORDER BY p.label, mine.scope_value`,
        [user.id]
      ),
    ]);
    return NextResponse.json({ absences, cover });
  } catch (e) {
    return doaFailure(e);
  }
}

export async function POST(req: NextRequest) {
  const { user, response } = await doaUser();
  if (response) return response;
  const parsed = z.object({ from: day, to: day }).safeParse(await req.json().catch(() => null));
  if (!parsed.success || parsed.data.to < parsed.data.from) {
    return NextResponse.json({ error: "Choose a start date and an end date on or after it." }, { status: 400 });
  }
  try {
    await query("INSERT INTO doa_absences (user_id, from_date, to_date) VALUES ($1,$2,$3)", [user.id, parsed.data.from, parsed.data.to]);
    // an absence that has already started is announced now; later ones by the hourly check (instrumentation.ts)
    await sendDueAwayNotices();
    return NextResponse.json({ ok: true });
  } catch (e) {
    return doaFailure(e);
  }
}

export async function DELETE(req: NextRequest) {
  const { user, response } = await doaUser();
  if (response) return response;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    await query("DELETE FROM doa_absences WHERE id = $1 AND user_id = $2", [id, user.id]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return doaFailure(e);
  }
}
