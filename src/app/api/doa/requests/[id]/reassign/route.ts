import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { doaFailure, doaUser } from "@/lib/doa/http";
import { notifyReassigned } from "@/lib/doa/notify";
import { reassign } from "@/lib/doa/requests";

const schema = z.object({ stepKey: z.string().min(1), userId: z.string().uuid(), reason: z.string().trim().min(1).max(500) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, response } = await doaUser({ admin: true });
  if (response) return response;
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Choose a step and a person, and give a reason." }, { status: 400 });
  }
  try {
    const result = await reassign(id, parsed.data.stepKey, parsed.data.userId, user, parsed.data.reason);
    if (result.active) await notifyReassigned(id, parsed.data.userId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return doaFailure(e);
  }
}
