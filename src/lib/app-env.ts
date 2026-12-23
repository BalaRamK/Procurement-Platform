/**
 * Which environment this copy of the app runs in, and how it treats outgoing email.
 *
 * - Production (the default): behaves exactly as before; email is sent normally.
 * - Staging (APP_ENV=staging): the separate test site that runs on a copy of the live data. It must never email real people.
 *
 * EMAIL_MODE: "live" sends normally, "log" sends nothing and only logs, "redirect" sends everything to EMAIL_REDIRECT_TO.
 * Production defaults to "live". Staging defaults to "log", and "live" is ignored there unless EMAIL_ALLOW_LIVE_IN_STAGING=true.
 */
export type AppEnv = "production" | "staging";
export type EmailMode = "live" | "log" | "redirect";

export function appEnv(): AppEnv {
  return process.env.APP_ENV?.trim().toLowerCase() === "staging" ? "staging" : "production";
}

export function isStaging() {
  return appEnv() === "staging";
}

export function emailRedirectTarget() {
  const target = process.env.EMAIL_REDIRECT_TO?.trim().toLowerCase() ?? "";
  return target.includes("@") ? target : "";
}

export function emailMode(): EmailMode {
  const configured = process.env.EMAIL_MODE?.trim().toLowerCase();
  const staging = isStaging();

  if (configured === "log") return "log";
  if (configured === "redirect") return emailRedirectTarget() ? "redirect" : "log"; // no target given: send nothing
  if (configured === "live") {
    if (!staging) return "live";
    return process.env.EMAIL_ALLOW_LIVE_IN_STAGING?.trim().toLowerCase() === "true" ? "live" : "log";
  }
  return staging ? "log" : "live";
}

/** One line describing the email behaviour, shown in the test-site banner. */
export function emailModeDescription() {
  const mode = emailMode();
  if (mode === "live") return "emails are sent";
  if (mode === "redirect") return `emails go only to ${emailRedirectTarget()}`;
  return "emails are not sent";
}
