/**
 * The path the app is served under. Empty when the app runs at the root of its own address (the live site, or a
 * subdomain); "/v2" when the test copy shares the live address (https://proc.qnulabs.com/v2). Set BASE_PATH in .env
 * before building; next.config.mjs passes it on as NEXT_PUBLIC_BASE_PATH so browser code can read it.
 *
 * Next.js adds the base path to <Link>, router.push and redirect() by itself, but NOT to fetch() calls, plain <a href>
 * links, or cookie paths. Use these helpers for those, otherwise they would hit the live site.
 */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");

/** Where NextAuth lives, e.g. "/api/auth" or "/v2/api/auth". */
export const AUTH_BASE_PATH = `${BASE_PATH}/api/auth`;

/** Adds the base path to a root-relative path ("/api/x" -> "/v2/api/x"). Anything else is returned unchanged. */
export function withBase(path: string) {
  return path.startsWith("/") && !path.startsWith("//") ? `${BASE_PATH}${path}` : path;
}

/** fetch() for the app's own pages and API: prefixes the base path to "/..." URLs. */
export function apiFetch(input: string, init?: RequestInit) {
  return fetch(withBase(input), init);
}
