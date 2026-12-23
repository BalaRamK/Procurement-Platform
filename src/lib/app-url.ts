/**
 * The address of the app itself, including any base path, with no trailing slash and no "/api/auth".
 * Used for links in emails and for OAuth redirect addresses.
 *
 * Reads APP_URL (e.g. https://proc.qnulabs.com/v2). If that is not set it uses NEXTAUTH_URL, dropping a trailing
 * "/api/auth" (on a base path NextAuth needs NEXTAUTH_URL to be https://proc.qnulabs.com/v2/api/auth).
 */
export function appBaseUrl() {
  const raw = (process.env.APP_URL || process.env.NEXTAUTH_URL || "").trim();
  return raw.replace(/\/+$/, "").replace(/\/api\/auth$/, "");
}
