"use client";

import { useRouter } from "next/navigation";

/** A filter that goes to a new address as soon as an option is chosen. */
export function FilterSelect({ label, value, options }: { label: string; value: string; options: { value: string; label: string; href: string }[] }) {
  const router = useRouter();
  return (
    <select aria-label={label} value={value} onChange={(e) => router.push(options.find((o) => o.value === e.target.value)!.href)}
      className={`h-8 rounded-md border px-2 text-[13px] font-medium ${value ? "border-[#050404] bg-[#050404] text-white" : "border-[#C3C8D2] bg-white text-[#2B2F3A]"}`}>
      {options.map((o) => <option key={o.value} value={o.value} className="bg-white text-[#050404]">{o.label}</option>)}
    </select>
  );
}
