"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { withBase } from "@/lib/base-path";
import { asRolesArray } from "@/types/db";

/** The DoA version's navigation: a single top bar in place of the sidebar. */
export function TopNav({ userRoles, canViewProductionStatus, canViewInsights, headerSlot }: { userRoles?: string[] | null; canViewProductionStatus?: boolean; canViewInsights?: boolean; headerSlot: React.ReactNode }) {
  const pathname = usePathname();
  const roles = asRolesArray(userRoles);
  const isAdmin = roles.includes("SUPER_ADMIN");
  const links: [string, string, boolean][] = [
    ["/inbox", "Inbox", true],
    ["/dashboard", "Requests", true],
    ["/production-status", "Production", isAdmin || !!canViewProductionStatus],
    ["/inventory-search", "Inventory", true],
    ["/insights", "Insights", isAdmin || !!canViewInsights],
    ["/admin", "Admin", isAdmin],
  ];
  const canRaise = isAdmin || roles.includes("REQUESTER");
  const isHere = (href: string) => pathname === href || pathname.startsWith(`${href}/`) || (href === "/dashboard" && pathname.startsWith("/requests/") && pathname !== "/requests/new");
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-3 px-3 py-2 sm:px-5 lg:px-6">
        <Image src={withBase("/brand/qnu-logo.png")} alt="QNu" width={72} height={40} unoptimized className="dark:hidden" />
        <Image src={withBase("/brand/qnu-logo-on-dark.png")} alt="QNu" width={72} height={40} unoptimized className="hidden dark:block" />
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {canRaise && <Link href="/requests/new" className="btn-primary whitespace-nowrap">New request</Link>}
          <Link href="/away" className="whitespace-nowrap text-sm text-slate-600 underline-offset-2 hover:underline">Away dates</Link>
          {headerSlot}
        </div>
        <nav aria-label="Main navigation" className="order-last flex w-full gap-1 overflow-x-auto">
          {links.filter(([, , show]) => show).map(([href, text]) => (
            <Link
              key={href}
              href={href}
              aria-current={isHere(href) ? "page" : undefined}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${isHere(href) ? "bg-[#FFEDE6] text-[#B8360F]" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
            >
              {text}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
