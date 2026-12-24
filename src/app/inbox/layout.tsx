import { userHasInsightsAccess } from "@/lib/insights-access";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { userHasProductionStatusAccess } from "@/lib/production-status-access";
import { MobileLayoutShell } from "@/components/layout/MobileLayoutShell";
import { TopBarUserEnhanced } from "@/components/layout/TopBarUserEnhanced";
import { doaEnabled } from "@/lib/doa/enabled";

export default async function InboxLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // decided here, above the loading placeholder, so the older version answers "not found" properly
  if (!doaEnabled()) notFound();
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/auth/signin");
  const canViewProductionStatus = await userHasProductionStatusAccess(session.user.id, session.user.roles);

  return (
    <MobileLayoutShell
      canViewInsights={await userHasInsightsAccess(session.user.id, session.user.roles)}
      userEmail={session.user.email}
      userRoles={session.user.roles}
      currentUserId={session.user.id}
      canViewProductionStatus={canViewProductionStatus}
      headerSlot={
        <div className="flex flex-1 justify-end">
          <TopBarUserEnhanced userEmail={session.user.email} userRoles={session.user.roles} currentUserId={session.user.id} activeRole={session.user.activeRole} />
        </div>
      }
    >
      {children}
    </MobileLayoutShell>
  );
}
