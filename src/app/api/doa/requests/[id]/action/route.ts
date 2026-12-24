import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { doaFailure, doaUser } from "@/lib/doa/http";
import { recordOrder, remind, reportProblem, withdraw } from "@/lib/doa/lifecycle";
import { notifyDeliveryProblem, notifyFlow, notifyOrderReapproval, notifyReminder, notifyWithdrawn } from "@/lib/doa/notify";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("withdraw"), reason: z.string().max(2000) }),
  z.object({ action: z.literal("remind") }),
  z.object({ action: z.literal("problem"), note: z.string().max(2000) }),
  z.object({
    action: z.literal("order"),
    supplier: z.string().trim().min(1, "Enter the supplier").max(200),
    number: z.string().trim().min(1, "Enter the order number").max(100),
    orderDate: date,
    expectedDate: date,
    amount: z.number().positive("Enter the final amount"),
  }),
]);

/** Everything that can be done to a request besides approving it. Who may do what is decided in lifecycle.ts. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, response } = await doaUser();
  if (response) return response;
  const { id } = await params;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: parsed.success ? "Request not found." : parsed.error.issues[0]?.message ?? "Check the form and try again." }, { status: 400 });
  }
  const data = parsed.data;
  try {
    if (data.action === "withdraw") {
      const { tell, tellBuyers } = await withdraw(id, user, data.reason);
      await notifyWithdrawn(id, data.reason.trim(), tell, tellBuyers);
    } else if (data.action === "remind") {
      await remind(id, user);
      await notifyReminder(id);
    } else if (data.action === "problem") {
      await reportProblem(id, user, data.note);
      await notifyDeliveryProblem(id, data.note.trim());
    } else {
      const { reapproval } = await recordOrder(id, user, data);
      if (reapproval) await notifyOrderReapproval(id);
      await notifyFlow(id);
      return NextResponse.json({ ok: true, reapproval });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return doaFailure(e);
  }
}
