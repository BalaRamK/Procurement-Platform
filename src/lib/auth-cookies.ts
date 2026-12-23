import type { NextAuthOptions } from "next-auth";
import { BASE_PATH } from "@/lib/base-path";

/**
 * Sign-in cookie settings for a copy of the app that shares the live site's address under a path (/v2).
 *
 * Browsers send cookies to every path of a host. Without this, signing in on /v2 would overwrite the live site's
 * session cookie (and log live users out), and the live cookie would be offered to /v2. So on a base path the cookies
 * get their own names and are limited to that path. At the root (BASE_PATH empty) this returns undefined and
 * NextAuth keeps its defaults, so the live site is unchanged.
 *
 * Kept free of database imports so the middleware (edge runtime) can use it.
 */
export function authCookies(): NextAuthOptions["cookies"] | undefined {
  if (!BASE_PATH) return undefined;
  const site = (process.env.APP_URL || process.env.NEXTAUTH_URL || "").trim();
  const secure = site.startsWith("https://");
  const prefix = `${secure ? "__Secure-" : ""}v2.`;
  const common = { sameSite: "lax" as const, path: BASE_PATH, secure };
  return {
    sessionToken: { name: `${prefix}next-auth.session-token`, options: { ...common, httpOnly: true } },
    callbackUrl: { name: `${prefix}next-auth.callback-url`, options: { ...common } },
    csrfToken: { name: `${prefix}next-auth.csrf-token`, options: { ...common, httpOnly: true } },
    pkceCodeVerifier: { name: `${prefix}next-auth.pkce.code_verifier`, options: { ...common, httpOnly: true, maxAge: 900 } },
    state: { name: `${prefix}next-auth.state`, options: { ...common, httpOnly: true, maxAge: 900 } },
    nonce: { name: `${prefix}next-auth.nonce`, options: { ...common, httpOnly: true } },
  };
}
