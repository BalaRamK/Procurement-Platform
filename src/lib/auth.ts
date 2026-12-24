import { doaEnabled } from "@/lib/doa/enabled";
import "@/lib/proxy"; // apply HTTP/HTTPS proxy from env before any outbound requests
import type { NextAuthOptions } from "next-auth";
import AzureADProvider from "next-auth/providers/azure-ad";
import CredentialsProvider from "next-auth/providers/credentials";
import { checkTestLogin, testLoginEnabled } from "@/lib/test-login";
import { query, queryOne } from "@/lib/db";
import type { UserRole, TeamName } from "@/types/db";
import { asRolesArray } from "@/types/db";
import { getProxyAgent } from "@/lib/node-proxy-agent";
import { authCookies } from "@/lib/auth-cookies";
import { BASE_PATH, withBase } from "@/lib/base-path";

const proxyAgent = getProxyAgent();

export const authOptions: NextAuthOptions = {
  providers: [
    AzureADProvider({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      tenantId: process.env.AZURE_AD_TENANT_ID!,
      ...(proxyAgent && { httpOptions: { agent: proxyAgent } }),
      // Use token claims only; skip Microsoft Graph profile-photo fetch (avoids fetch failures behind proxy).
      profile(profile: { sub?: string; name?: string; email?: string; preferred_username?: string }) {
        return {
          id: profile.sub ?? "",
          name: profile.name ?? profile.preferred_username ?? null,
          email: profile.email ?? profile.preferred_username ?? null,
          image: null,
        };
      },
    }),
    // Test site only: sign in as a fake persona (see src/lib/test-login.ts). Not registered anywhere else.
    ...(testLoginEnabled()
      ? [
          CredentialsProvider({
            id: "test-login",
            name: "Test sign-in",
            credentials: {
              email: { label: "Persona", type: "text" },
              password: { label: "Test password", type: "password" },
            },
            async authorize(credentials) {
              const email = credentials?.email?.trim().toLowerCase() ?? "";
              if (!checkTestLogin(email, credentials?.password ?? "")) return null;
              const row = await queryOne<{ id: string; name: string | null; email: string }>(
                "SELECT id, name, email FROM users WHERE LOWER(email) = $1 AND status = true ORDER BY created_at ASC LIMIT 1",
                [email]
              );
              return row ? { id: row.id, name: row.name, email: row.email } : null;
            },
          }),
        ]
      : []),
  ],
  callbacks: {
    async signIn({ user, account }) {
      if (!user.email) return false;
      const email = (user.email as string).trim().toLowerCase();
      const profiles = await query<{ id: string; status: boolean; azureId: string | null }>(
        'SELECT id, status, azure_id AS "azureId" FROM users WHERE email = $1',
        [email]
      );
      const anyActive = profiles.some((p) => p.status);
      if (profiles.length > 0 && !anyActive) return false;
      if (profiles.length === 0) {
        await query(
          `INSERT INTO users (email, name, azure_id, roles, status)
           VALUES ($1, $2, $3, ARRAY['REQUESTER']::"UserRole"[], true)`,
          [email, user.name ?? null, account?.providerAccountId ?? null]
        );
      } else if (account?.provider === "azure-ad" && account?.providerAccountId && profiles.length > 0) {
        const first = profiles[0];
        if (!first.azureId) {
          await query(
            'UPDATE users SET azure_id = $1, name = COALESCE($2, name), updated_at = now() WHERE id = $3',
            [account.providerAccountId, user.name ?? null, first.id]
          );
        }
      }
      return true;
    },
    // Keeps sign-in and sign-out landing inside this copy of the app. Matters when it runs under a base path (/v2):
    // NextAuth would otherwise send "/dashboard" to the root, which is the live site. At the root this is the default behaviour.
    async redirect({ url, baseUrl }) {
      const inside = (path: string) => !BASE_PATH || path === BASE_PATH || path.startsWith(`${BASE_PATH}/`);
      if (url.startsWith("/") && !url.startsWith("//")) return `${baseUrl}${inside(url) ? url : `${BASE_PATH}${url}`}`;
      try {
        const parsed = new URL(url);
        if (parsed.origin === baseUrl && inside(parsed.pathname)) return url;
      } catch {
        // not a valid URL: fall through to home
      }
      return `${baseUrl}${BASE_PATH}`;
    },
    async jwt({ token, user, trigger, session: updateSession }) {
      if (trigger === "update") {
        if (updateSession?.selectedUserId) {
          token.selectedUserId = updateSession.selectedUserId as string;
          // Clear selected role when switching profile so we default to primary role of new profile
          token.selectedRole = null;
        }
        if (updateSession?.selectedRole !== undefined) {
          token.selectedRole = (updateSession.selectedRole as string) ?? null;
        }
        return token;
      }
      if (user?.email) {
        const email = (user.email as string).trim().toLowerCase();
        let profiles: { id: string; roles?: unknown; role?: unknown; team: string | null }[] = [];
        try {
          profiles = await query(
            'SELECT id, roles, team FROM users WHERE LOWER(email) = $1 AND status = true ORDER BY created_at ASC',
            [email]
          );
        } catch {
          try {
            profiles = await query(
              'SELECT id, role, team FROM users WHERE LOWER(email) = $1 AND status = true ORDER BY created_at ASC',
              [email]
            );
          } catch {
            // run db:migrate-roles
          }
        }
        if (profiles.length > 0) {
          const selected = profiles[0];
          const rolesVal = (selected as { roles?: unknown; role?: unknown }).roles ?? (selected as { role?: unknown }).role;
          token.selectedUserId = selected.id;
          token.roles = asRolesArray(rolesVal);
          token.id = selected.id;
          token.team = (selected.team as TeamName) ?? undefined;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        const selectedId = token.selectedUserId as string | undefined;
        const email = session.user.email?.trim().toLowerCase();
        let rolesFromDb: UserRole[] = [];
        let userId: string | undefined;
        let team: TeamName | null = null;

        if (email) {
          try {
            const profiles = await query<{ id: string; roles?: unknown; role?: unknown; team: string | null }>(
              'SELECT id, roles, team FROM users WHERE LOWER(email) = $1 AND status = true ORDER BY created_at ASC',
              [email]
            );
            const selected = selectedId
              ? profiles.find((p) => p.id === selectedId)
              : profiles[0];
            if (selected) {
              rolesFromDb = asRolesArray(selected.roles ?? selected.role);
              userId = selected.id;
              team = (selected.team ?? null) as TeamName | null;
            }
          } catch {
            try {
              const legacy = await query<{ id: string; role: unknown; team: string | null }>(
                'SELECT id, role, team FROM users WHERE LOWER(email) = $1 AND status = true ORDER BY created_at ASC',
                [email]
              );
              const selected = selectedId ? legacy.find((p) => p.id === selectedId) : legacy[0];
              if (selected) {
                rolesFromDb = asRolesArray(selected.role);
                userId = selected.id;
                team = (selected.team ?? null) as TeamName | null;
              }
            } catch {
              // columns missing: run db:migrate-roles
            }
          }
        }

        const finalRoles = rolesFromDb.length > 0 ? rolesFromDb : [];
        session.user.roles = finalRoles;
        session.user.id = userId;
        session.user.team = team;

        // Resolve active role: use selectedRole from token if it is still valid for this profile
        const selectedRole = token.selectedRole as UserRole | null | undefined;
        if (selectedRole && finalRoles.includes(selectedRole)) {
          session.user.activeRole = selectedRole;
        } else if (finalRoles.length > 0) {
          const { getPrimaryRole } = await import("@/types/db");
          session.user.activeRole = getPrimaryRole(finalRoles);
        } else {
          session.user.activeRole = null;
        }
      }
      return session;
    },
  },
  // NextAuth uses this address as written when it redirects, so it needs the base path itself.
  pages: {
    signIn: withBase("/auth/signin"),
    // the new version has its own sign-out page, and shows sign-in errors on the sign-in page
    ...(doaEnabled() ? { signOut: withBase("/auth/signout"), error: withBase("/auth/signin") } : {}),
  },
  cookies: authCookies(),
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  secret: process.env.NEXTAUTH_SECRET,
};
