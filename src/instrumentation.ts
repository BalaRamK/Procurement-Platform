/**
 * Next.js instrumentation: runs once when the Node process starts. Next.js 14 only calls it when
 * experimental.instrumentationHook is on, which next.config.mjs does for the new version only.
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
    if (!isStaging()) {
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
