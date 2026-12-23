import { userHasInsightsAccess } from "@/lib/insights-access";
import { Suspense } from "react";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { MobileLayoutShell } from "@/components/layout/MobileLayoutShell";
import { HeaderSearch } from "@/components/layout/HeaderSearch";
import { AdminNav } from "@/components/admin/AdminNav";
import { doaEnabled } from "@/lib/doa/enabled";
import { TopBarUserEnhanced } from "@/components/layout/TopBarUserEnhanced";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/auth/signin");
  if (!session.user.roles?.includes("SUPER_ADMIN")) redirect("/dashboard");

  return (
    <MobileLayoutShell
      canViewInsights={await userHasInsightsAccess(session.user.id, session.user.roles)}
      userEmail={session.user.email}
      userRoles={session.user.roles}
      currentUserId={session.user.id}
      headerSlot={
        <>
          <div className="backdrop-liquid flex-1 rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 shadow-sm dark:border-slate-600/50 dark:bg-slate-800/50">
            <Suspense fallback={<input type="search" placeholder="Search users, templates, reports…" className="w-full bg-transparent text-sm text-slate-700 placeholder-slate-400 outline-none dark:text-slate-200 dark:placeholder-slate-400" readOnly aria-label="Search" />}>
              <HeaderSearch placeholder="Search users, templates, reports…" />
            </Suspense>
          </div>
          <TopBarUserEnhanced userEmail={session.user.email} userRoles={session.user.roles} currentUserId={session.user.id} activeRole={session.user.activeRole} />
        </>
      }
    >
      {doaEnabled() ? (
        <div className="lg:flex">
          <Suspense fallback={null}><AdminNav /></Suspense>
          <div className="min-w-0 flex-1 px-4 pb-12 pt-2 sm:px-6 lg:px-8 lg:pt-7">{children}</div>
        </div>
      ) : children}
    </MobileLayoutShell>
  );
}
