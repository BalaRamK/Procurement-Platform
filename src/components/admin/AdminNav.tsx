"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

const LINKS: [string, string][] = [
  ["/admin", "Users and roles"],
  ["/admin/doa", "Approval limits and approvers"],
  ["/admin/request-options", "Request options"],
  ["/admin/approval-routing", "Earlier route settings"],
  ["/admin/email-templates", "Email templates"],
  ["/admin/email-templates?tab=delivery", "Email delivery"],
  ["/admin/reports", "Reports and storage"],
];

/** The admin area's own menu in the new design: a side list on a computer, a scrolling row on a phone. */
export function AdminNav() {
  const pathname = usePathname();
  const delivery = useSearchParams().get("tab") === "delivery";
  const isHere = (href: string) =>
    href.includes("?") ? pathname === "/admin/email-templates" && delivery
    : href === "/admin" ? pathname === "/admin" || pathname.startsWith("/admin/users")
    : pathname === href && !(href === "/admin/email-templates" && delivery);
  return (
    <nav aria-label="Admin" className="q-row flex gap-1 overflow-x-auto border-[#DCDFE6] px-4 py-3 lg:w-[240px] lg:shrink-0 lg:flex-col lg:gap-0.5 lg:border-r lg:px-3 lg:py-7">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={isHere(href) ? "page" : undefined}
          className={`shrink-0 rounded-md px-3 py-[9px] text-sm font-medium ${isHere(href) ? "bg-white text-[#050404] shadow-[0_1px_2px_rgba(16,24,40,.06)]" : "text-[#2B2F3A] hover:bg-[#E4E6EC]"}`}>{label}</Link>
      ))}
    </nav>
  );
}
