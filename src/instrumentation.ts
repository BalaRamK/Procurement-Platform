/**
 * Next.js instrumentation: runs once when the Node process starts.
 * Optionally refreshes the Zoho Books access token every 45 minutes (tokens typically last 1 hour).
 *
 * Next 14.2 never ran this file (it needed experimental.instrumentationHook), Next 15 always does. The timer is
 * therefore opt-in (ZOHO_PROACTIVE_REFRESH="true"), so upgrading does not start calling Zoho on its own.
 * Tokens are still refreshed on demand.
 */

const ZOHO_REFRESH_INTERVAL_MS = 45 * 60 * 1000; // 45 minutes

export async function register() {
  // The import must stay inside this block: the compiler drops it from the Edge build, which has no Node modules.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.ZOHO_PROACTIVE_REFRESH !== "true") return;

    const { refreshZohoBooksToken } = await import("@/lib/zoho-refresh");

    const runRefresh = () => {
      refreshZohoBooksToken().then((result) => {
        if (result.token) {
          console.log("[Zoho] Proactive token refresh OK");
        }
      });
    };

    // Refresh every 45 minutes
    setInterval(runRefresh, ZOHO_REFRESH_INTERVAL_MS);

    // Run once after a short delay so the in-memory token is fresh without blocking startup
    setTimeout(runRefresh, 10_000);
  }
}
