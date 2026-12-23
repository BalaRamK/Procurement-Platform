import { withAuth } from "next-auth/middleware";
import { authCookies } from "@/lib/auth-cookies";

/**
 * Middleware only checks that the user is signed in (has a token).
 * Role checks (e.g. SUPER_ADMIN for /admin) are done in layout/page via getServerSession,
 * which fetches fresh role from DB so role changes take effect without re-sign-in.
 *
 * The sign-in page path stays without the base path here: this middleware adds it itself.
 * The cookie names must match the ones in authOptions (see auth-cookies.ts).
 */
export default withAuth({
  callbacks: {
    authorized: ({ token }) => !!token,
  },
  pages: { signIn: "/auth/signin" },
  cookies: authCookies(),
});

export const config = {
  matcher: ["/", "/dashboard/:path*", "/admin/:path*", "/requests/:path*", "/inbox/:path*", "/away/:path*", "/insights/:path*"],
};
