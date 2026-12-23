import { NextResponse } from "next/server";
import { doaFailure, doaUser } from "@/lib/doa/http";
import { loadDoaConfig } from "@/lib/doa/store";

export const dynamic = "force-dynamic";

/** What the new request form offers: expense heads and which currencies can be converted. */
export async function GET() {
  const { response } = await doaUser();
  if (response) return response;
  try {
    const config = await loadDoaConfig();
    return NextResponse.json({
      heads: config.heads.map((h) => ({ code: h.code, label: h.label })),
      currencies: ["INR"].concat(Object.keys(config.fxToInr)),
    });
  } catch (e) {
    return doaFailure(e);
  }
}
