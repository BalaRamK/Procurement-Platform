import { NextResponse } from "next/server";
import { doaFailure, doaUser } from "@/lib/doa/http";
import { loadDoaConfig } from "@/lib/doa/store";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/** What the new request form offers: expense heads and which currencies can be converted. */
export async function GET() {
  const { user, response } = await doaUser();
  if (response) return response;
  try {
    const [config, recent] = await Promise.all([
      loadDoaConfig(),
      // offered under "copy from a past request"
      query("SELECT id, request_id, title FROM tickets WHERE requester_id = $1 AND status::text <> 'DRAFT' ORDER BY created_at DESC LIMIT 20", [user.id]),
    ]);
    return NextResponse.json({
      recent,
      heads: config.heads.map((h) => ({ code: h.code, label: h.label })),
      currencies: ["INR"].concat(Object.keys(config.fxToInr)),
    });
  } catch (e) {
    return doaFailure(e);
  }
}
