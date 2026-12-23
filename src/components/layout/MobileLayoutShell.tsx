"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { TopNav } from "@/components/layout/TopNav";

type MobileLayoutShellProps = {
  userEmail?: string | null;
  userRoles?: string[] | null;
  currentUserId?: string | null;
  canViewProductionStatus?: boolean;
  canViewInsights?: boolean;
  headerSlot: React.ReactNode;
  children: React.ReactNode;
};

export function MobileLayoutShell({
  userEmail,
  userRoles,
  currentUserId,
  canViewProductionStatus,
  canViewInsights,
  headerSlot,
  children,
}: MobileLayoutShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  // Set at build time on deployments with the DoA version switched on (see next.config.mjs).
  if (process.env.NEXT_PUBLIC_DOA_ENABLED === "true") {
    return (
      <div className="relative z-10">
        <TopNav userEmail={userEmail} userRoles={userRoles} currentUserId={currentUserId} canViewProductionStatus={canViewProductionStatus} canViewInsights={canViewInsights} />
        {/* the inbox and admin lay out their own panes edge to edge */}
        <main className={pathname === "/inbox" || pathname.startsWith("/admin") ? "" : "px-4 pb-12 pt-5 sm:px-6 lg:px-8 lg:pt-7"} id="main-content">{children}</main>
      </div>
    );
  }

  return (
    <div className="relative z-10 flex min-h-screen">
      <AppSidebar
        userEmail={userEmail}
        userRoles={userRoles}
        currentUserId={currentUserId}
        canViewProductionStatus={canViewProductionStatus}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />
      <main className="flex-1 overflow-auto" id="main-content">
        <header className="sticky top-0 z-20 border-b border-slate-200/90 bg-white/95 shadow-sm backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-900/95">
          <div className="mx-auto flex w-full max-w-7xl items-center gap-3 px-3 py-3 sm:gap-4 sm:px-5 lg:px-6">
            <button
              type="button"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 dark:border-slate-600/60 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700/80 md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            {headerSlot}
          </div>
        </header>
        <div className="mx-auto w-full max-w-7xl px-3 py-4 pb-8 sm:px-5 sm:py-6 lg:px-6">{children}</div>
      </main>
    </div>
  );
}
