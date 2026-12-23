import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { doaFailure, doaUser } from "@/lib/doa/http";
import { notifyFlow } from "@/lib/doa/notify";
import { decide } from "@/lib/doa/requests";

const schema = z.object({ decision: z.enum(["approve", "reject", "redo"]), remarks: z.string().max(2000).default("") });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, response } = await doaUser();
  if (response) return response;
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    const result = await decide(id, parsed.data.decision, user, parsed.data.remarks);
    await notifyFlow(id, parsed.data.decision === "approve");
    return NextResponse.json({ status: result.status });
  } catch (e) {
    return doaFailure(e);
  }
}
