/** Shared bits for the DoA web endpoints. */
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { asRolesArray } from "@/types/db";
import { doaEnabled } from "./enabled";
import { doaErrorCode } from "./engine";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** The signed-in user, or the response to return instead. The endpoints do not exist where DoA is switched off. */
export async function doaUser(opts: { admin?: boolean } = {}) {
  if (!doaEnabled()) return { response: fail("Not found", 404) };
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || !session.user.email) return { response: fail("Unauthorized", 401) };
  const roles = asRolesArray(session.user.roles);
  if (opts.admin && roles.indexOf("SUPER_ADMIN") < 0) return { response: fail("Forbidden", 403) };
  return { user: { ...session.user, id: session.user.id, email: session.user.email, roles } };
}

/** Turns the flow's own errors into readable responses; anything else is logged and reported as a failure. */
export function doaFailure(e: unknown) {
  const err = e as { message?: string; doaErrorCode?: string; flowErrorCode?: string; requestFlowErrorCode?: string };
  const code = err.requestFlowErrorCode;
  if (code === "NOT_FOUND") return fail(err.message!, 404);
  if (code === "NOT_REQUESTER" || code === "OWN_REQUEST" || code === "NOT_ALLOWED" || err.flowErrorCode === "NOT_YOUR_STEP") return fail(err.message!, 403);
  if (code === "WRONG_STATE") return fail(err.message!, 409);
  if (code || err.flowErrorCode || doaErrorCode(e)) return fail(err.message!, 400);
  console.error("[DoA]", e);
  return fail("Something went wrong. Please try again.", 500);
}
