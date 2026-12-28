import { NextResponse } from "next/server";
import { refuseUnlessAdmin } from "@/lib/require-admin";
import { refreshZohoBooksToken } from "@/lib/zoho-refresh";

/**
 * GET /api/zoho/refresh
 * Manually trigger Zoho Books token refresh to verify refresh is configured and working.
 * Administrators only. Returns success/error and hint for debugging.
 */
export async function GET() {
  const refused = await refuseUnlessAdmin();
  if (refused) return refused;

  const result = await refreshZohoBooksToken();

  if (result.token) {
    return NextResponse.json({
      success: true,
      message: "Token refreshed successfully",
      tokenLength: result.token.length,
    });
  }

  return NextResponse.json({
    success: false,
    error: result.error,
    hint: result.hint,
    diagnostics: result.diagnostics,
  });
}
