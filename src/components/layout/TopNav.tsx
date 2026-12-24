"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { apiFetch } from "@/lib/base-path";
import { asRolesArray } from "@/types/db";
import { Icon } from "@/components/doa/ui";
import { NotificationBell } from "./NotificationBell";
import { TopBarUserEnhanced } from "./TopBarUserEnhanced";

type Props = { userEmail?: string | null; userRoles?: string[] | null; currentUserId?: string | null; canViewProductionStatus?: boolean; canViewInsights?: boolean };

/** The DoA version's navigation: one black bar on every page, in place of the sidebar. */
export function TopNav({ userEmail, userRoles, currentUserId, canViewProductionStatus, canViewInsights }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuSearchRef = useRef<HTMLInputElement>(null);
  const roles = asRolesArray(userRoles);
  const isAdmin = roles.includes("SUPER_ADMIN");
  const canRaise = isAdmin || roles.includes("REQUESTER");
  const links: [string, string, boolean][] = [
    ["/inbox", "Inbox", true],
    ["/dashboard", "Requests", true],
    ["/production-status", "Production", isAdmin || !!canViewProductionStatus],
    ["/inventory-search", "Inventory", true],
    ["/insights", "Insights", isAdmin || !!canViewInsights],
    ["/admin", "Admin", isAdmin],
  ];
  const shown = links.filter(([, , show]) => show);
  const isHere = (href: string) => pathname === href || pathname.startsWith(`${href}/`) || (href === "/dashboard" && pathname.startsWith("/requests/") && pathname !== "/requests/new");

  useEffect(() => {
    setOpen(false);
    const load = () => apiFetch("/api/doa/inbox-count").then((r) => (r.ok ? r.json() : null)).then((d) => d && setCount(d.count)).catch(() => {});
    void load();
    window.addEventListener("inbox-changed", load);
    return () => window.removeEventListener("inbox-changed", load);
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        // on a phone the box lives in the menu, so open that first
        if (searchRef.current?.offsetParent) searchRef.current.focus();
        else {
          setOpen(true);
          requestAnimationFrame(() => menuSearchRef.current?.focus());
        }
      }
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const search = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    setOpen(false);
    router.push(q ? `/dashboard?view=list&q=${encodeURIComponent(q)}` : "/dashboard");
  };
  const badge = count > 0 && <span className="rounded bg-[#F76641] px-1.5 text-[12px] font-semibold leading-[18px] text-[#050404]" aria-label={`${count} waiting for you`}>{count}</span>;

  return (
    <header className="q-dark sticky top-0 z-30 bg-[#050404] text-white">
      <div className="flex h-14 items-center gap-3 px-4 lg:gap-6 lg:px-6">
        <Link href="/inbox" aria-label="QNu Procurement, go to the inbox" className="flex shrink-0 items-baseline gap-3">
          <span aria-hidden="true" className="q-figure flex items-center !font-semibold text-[18px] !tracking-[.22em] !text-white">
            Q<svg width="17" height="10" viewBox="0 0 17 10" fill="none" stroke="#F76641" strokeWidth="1.8" className="mr-[.22em]"><path d="M0 5h15M11 1l4 4-4 4" /></svg>NU
          </span>
          <span aria-hidden="true" className="hidden font-mono text-[10.5px] tracking-[.16em] text-[#8A91A0] sm:inline lg:hidden xl:inline">PROCUREMENT</span>
        </Link>

        <nav aria-label="Main navigation" className="hidden h-full items-stretch gap-[22px] lg:flex">
          {shown.map(([href, text]) => (
            <Link key={href} href={href} aria-current={isHere(href) ? "page" : undefined}
              className={`flex items-center gap-2 border-b-2 pt-0.5 text-sm font-medium ${isHere(href) ? "border-[#F76641] text-white" : "border-transparent text-[#C9CED8] hover:text-white"}`}>
              {text}{href === "/inbox" && badge}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex min-w-0 items-center gap-2 lg:gap-3">
          <form role="search" onSubmit={search} className="relative hidden w-[280px] min-w-[130px] shrink md:block">
            <span className="absolute left-3 top-[10px] text-[#8A91A0]"><Icon name="search" /></span>
            <input ref={searchRef} name="q" type="search" aria-label="Search requests, items and suppliers" placeholder="Search requests and items" className="h-9 w-full rounded-md border border-[#2A2D35] bg-[#14161B] pl-9 pr-3 text-[13px] text-white placeholder:text-[#8A91A0] xl:pr-14" />
            <kbd className="pointer-events-none absolute right-2 top-2 hidden rounded border border-[#2A2D35] px-1.5 font-mono text-[10.5px] leading-[18px] text-[#8A91A0] xl:block">Ctrl K</kbd>
          </form>
          {canRaise && (
            <Link href="/requests/new" className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#F76641] px-3 text-[13.5px] font-medium text-[#050404] hover:bg-[#E9552F]">
              <Icon name="plus" size={14} /><span className="hidden sm:inline lg:hidden xl:inline">New request</span><span className="sm:hidden lg:inline xl:hidden">New</span>
            </Link>
          )}
          <NotificationBell />
          <TopBarUserEnhanced userEmail={userEmail} userRoles={userRoles} currentUserId={currentUserId} activeRole={session?.user?.activeRole} />
          <button type="button" aria-label="Menu" aria-expanded={open} aria-controls="phone-menu" onClick={() => setOpen(!open)} className="relative flex h-9 w-9 items-center justify-center rounded-md border border-[#2A2D35] text-[#C9CED8] lg:hidden">
            <Icon name={open ? "close" : "menu"} />
            {!open && count > 0 && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[#F76641]" />}
          </button>
        </div>
      </div>

      {open && (
        <div id="phone-menu" className="border-t border-[#2A2D35] px-4 pb-4 pt-3 lg:hidden">
          <form role="search" onSubmit={search}>
            <input ref={menuSearchRef} name="q" type="search" aria-label="Search requests, items and suppliers" placeholder="Search requests and items" className="h-11 w-full rounded-md border border-[#2A2D35] bg-[#14161B] px-3 text-white placeholder:text-[#8A91A0]" />
          </form>
          <nav aria-label="Main navigation" className="mt-2 grid">
            {shown.map(([href, text]) => (
              <Link key={href} href={href} aria-current={isHere(href) ? "page" : undefined} className={`flex h-11 items-center gap-2 border-l-2 px-3 font-medium ${isHere(href) ? "border-[#F76641] text-white" : "border-transparent text-[#C9CED8]"}`}>
                {text}{href === "/inbox" && badge}
              </Link>
            ))}
          </nav>
        </div>
      )}
    </header>
  );
}
