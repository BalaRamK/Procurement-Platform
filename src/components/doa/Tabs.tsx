"use client";

import { useState } from "react";

/** Tabs across the top of a page. Only the open panel is mounted. */
export function Tabs({ tabs }: { tabs: { id: string; label: string; count?: number; panel: React.ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0].id);
  const move = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const next = tabs[(i + step + tabs.length) % tabs.length].id;
    setActive(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <div>
      <div role="tablist" className="flex gap-6 overflow-x-auto overflow-y-hidden border-b border-[#DCDFE6]">
        {tabs.map((t, i) => (
          <button key={t.id} id={`tab-${t.id}`} type="button" role="tab" aria-selected={t.id === active} aria-controls="tab-panel" tabIndex={t.id === active ? 0 : -1} onClick={() => setActive(t.id)} onKeyDown={(e) => move(e, i)}
            className={`flex items-center gap-1.5 whitespace-nowrap border-b-2 pb-2.5 pt-1 text-sm ${t.id === active ? "border-[#F76641] font-semibold text-[#050404]" : "border-transparent font-medium text-[#566074] hover:text-[#050404]"}`}>
            {t.label}{t.count != null && <span className="font-mono text-xs font-normal text-[#566074]">{t.count}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${active}`} className="pt-5">{tabs.find((t) => t.id === active)?.panel}</div>
    </div>
  );
}
