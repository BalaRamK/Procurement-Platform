import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

/** A response to return when the caller is not a Super Admin; null when they are. */
export async function refuseUnlessAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!session.user.roles?.includes("SUPER_ADMIN")) return NextResponse.json({ error: "Only an administrator can do this" }, { status: 403 });
  return null;
}
