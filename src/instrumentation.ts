/**
 * Next.js instrumentation: runs once when the Node process starts.
 *
 * The new version runs its hourly away notices and waiting reminders here. The Zoho Books token refresh is opt-in
 * (ZOHO_PROACTIVE_REFRESH="true"): the live site never ran it on Next 14, so upgrading must not start calling Zoho
 * on its own. Tokens are still refreshed on demand.
 */

const HOUR_MS = 60 * 60 * 1000;
const ZOHO_REFRESH_INTERVAL_MS = 45 * 60 * 1000; // Zoho tokens typically last 1 hour

export async function register() {
  // kept inside this positive check so the edge build leaves the database code out
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { doaEnabled } = await import("@/lib/doa/enabled");
    if (doaEnabled()) {
      const { sendDueAwayNotices } = await import("@/lib/doa/notify");
      setTimeout(sendDueAwayNotices, 20_000);
      setInterval(sendDueAwayNotices, HOUR_MS);
      const { sendDueWaitingReminders } = await import("@/lib/doa/reminders");
      setTimeout(sendDueWaitingReminders, 60_000);
      setInterval(sendDueWaitingReminders, HOUR_MS);
    }

    // the test site must not touch the live Zoho account
    const { isStaging } = await import("@/lib/app-env");
    if (process.env.ZOHO_PROACTIVE_REFRESH === "true" && !isStaging()) {
      const { refreshZohoBooksToken } = await import("@/lib/zoho-refresh");
      const runRefresh = () => {
        refreshZohoBooksToken().then((result) => {
          if (result.token) console.log("[Zoho] Proactive token refresh OK");
        });
      };
      setInterval(runRefresh, ZOHO_REFRESH_INTERVAL_MS);
      setTimeout(runRefresh, 10_000);
    }
  }
}
