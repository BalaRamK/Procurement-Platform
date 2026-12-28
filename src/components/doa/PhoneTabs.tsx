import Link from "next/link";

/** The three places a phone user goes, within reach of a thumb. */
export function PhoneTabs({ active, canRaise }: { active: "inbox" | "requests"; canRaise: boolean }) {
  const tabs = [
    { key: "inbox", href: "/inbox", label: "For you" },
    { key: "requests", href: "/dashboard?view=list", label: "Requests" },
    ...(canRaise ? [{ key: "new", href: "/requests/new", label: "New request" }] : []),
  ];
  return (
    <nav aria-label="Quick links" className="q-glass sticky bottom-0 z-20 -mx-4 -mb-5 !mt-auto flex border-t border-[#DCDFE6] bg-white lg:hidden">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined}
          className={`flex min-h-[52px] flex-1 items-center justify-center text-[13px] font-medium ${t.key === active ? "shadow-[inset_0_2px_0_#F76641]" : "text-[#566074]"}`}>{t.label}</Link>
      ))}
    </nav>
  );
}
