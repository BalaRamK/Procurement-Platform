import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { doaEnabled } from "@/lib/doa/enabled";
import { inboxCount } from "@/lib/doa/views";
import { getPrimaryRole } from "@/types/db";

export const dynamic = "force-dynamic";

/** The number beside "Inbox" in the top bar. */
export async function GET() {
  if (!doaEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const user = (await getServerSession(authOptions))?.user;
  if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ count: await inboxCount({ id: user.id, role: user.activeRole ?? getPrimaryRole(user.roles), team: user.team ?? null }) });
}
