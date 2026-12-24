import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { doaFailure, doaUser } from "@/lib/doa/http";
import { firstIssue, routeSchema, toRequestInput } from "@/lib/doa/request-body";
import { planRequest } from "@/lib/doa/requests";

/** "Who will approve this?" for the form, before anything is saved. */
export async function POST(req: NextRequest) {
  const { user, response } = await doaUser();
  if (response) return response;
  const parsed = routeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  try {
    const { route, steps, thresholds } = await planRequest(toRequestInput(parsed.data), user.id, user.team ?? parsed.data.teamName);
    const people = await query<{ id: string; name: string | null; email: string }>("SELECT id, name, email FROM users WHERE id = ANY($1::uuid[])", [
      steps.map((s) => s.assigneeIds[0]).filter(Boolean),
    ]);
    const limit = (key: string | null) => thresholds.find((t) => t.key === key)?.amountInr;
    const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
    const top = { CFO: "the CFO", CEO: "the CEO", BOARD: "the Board" }[route.rule.finalLevel];
    const above = limit(route.rule.above);
    const upTo = limit(route.rule.upTo);
    return NextResponse.json({
      why: above ? `The ${route.drivenBy === "total" ? "total" : "largest item"} is over ${rupees(above)}, so it goes up to ${top}.`
        : upTo ? `Up to ${rupees(upTo)}, so it stops at ${top}.` : null,
      totalInr: route.totalInr,
      steps: steps.map((s) => ({
        key: s.key,
        label: s.label,
        group: s.group,
        status: s.status,
        person: people.find((p) => p.id === s.assigneeIds[0])?.name ?? null,
      })),
    });
  } catch (e) {
    return doaFailure(e);
  }
}
