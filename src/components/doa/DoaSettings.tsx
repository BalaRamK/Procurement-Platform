"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/base-path";
import { TEAM_NAMES } from "@/types/db";

type Data = {
  positions: { code: string; label: string }[];
  holders: { id: string; positionCode: string; isAlternate: boolean; team: string | null; name: string | null; email: string }[];
  users: { id: string; name: string | null; email: string }[];
  thresholds: { key: string; label: string; amountInr: number }[];
  heads: { code: string; label: string; legacyL1Enabled: boolean; legacyCdoEnabled: boolean; procurementHeadReview: boolean }[];
  fx: { currency: string; rateToInr: number }[];
};

const SWITCHES = [
  ["legacy_l1_enabled", "legacyL1Enabled", "L1 manager first"],
  ["legacy_cdo_enabled", "legacyCdoEnabled", "CDO after CFO"],
  ["procurement_head_review", "procurementHeadReview", "Procurement head with FC"],
] as const;

export function DoaSettings() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  // new holders are added for this team; empty means all teams
  const [team, setTeam] = useState("");

  const load = () =>
    apiFetch("/api/admin/doa")
      .then(async (r) => (r.ok ? setData(await r.json()) : setError("Could not load the settings. Have the DoA migrations been run?")))
      .catch(() => setError("Could not load the settings."));
  useEffect(() => {
    void load();
  }, []);

  async function save(body: unknown) {
    const res = await apiFetch("/api/admin/doa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setError(res.ok ? "" : (await res.json().catch(() => ({}))).error ?? "That did not work.");
    setSaved(res.ok ? "Saved." : "");
    void load();
  }

  if (!data) return <p className="text-sm">{error || "Loading…"}</p>;
  return (
    <div className="space-y-6 text-sm">
      <h1 className="text-xl font-semibold">Approval limits and approvers</h1>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <p role="status" className="text-green-700">{saved}</p>

      <section className="card p-4">
        <h2 className="mb-3 text-base font-semibold">Who holds each position</h2>
        <label className="mb-3 flex flex-wrap items-center gap-2">Add people for
          <select className="input-base !w-auto" value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="">all teams</option>
            {TEAM_NAMES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")} only</option>)}
          </select>
          <span className="text-slate-500">A team&apos;s own holder (for example its department CXO) is used instead of the all-teams one.</span>
        </label>
        <div className="space-y-3">
          {data.positions.map((p) => (
            <div key={p.code} className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
              <span className="w-56 font-medium">{p.label}</span>
              {data.holders.filter((h) => h.positionCode === p.code).map((h) => (
                <span key={h.id} className="rounded-md bg-slate-100 px-2 py-1 dark:bg-slate-800">
                  {h.name ?? h.email}{h.isAlternate ? " (alternate)" : ""}{h.team ? ` [${h.team.replace(/_/g, " ")}]` : ""}{" "}
                  <button type="button" aria-label={`Remove ${h.name ?? h.email} from ${p.label}`} className="inline-flex h-6 w-6 items-center justify-center" onClick={() => window.confirm(`Remove ${h.name ?? h.email} from ${p.label}? Waiting requests move to the remaining holders.`) && save({ type: "removeHolder", id: h.id })}>×</button>
                </span>
              ))}
              {(["Add holder", "Add alternate"] as const).map((text) => (
                <select key={text} aria-label={`${text} for ${p.label}`} className="input-base !w-auto" value=""
                  onChange={(e) => e.target.value && save({ type: "addHolder", position: p.code, userId: e.target.value, alternate: text === "Add alternate", team: team || null })}>
                  <option value="">{text}…</option>
                  {data.users.map((u) => <option key={u.id} value={u.id}>{u.name ?? u.email}</option>)}
                </select>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-base font-semibold">Amount limits (INR)</h2>
        <div className="flex flex-wrap gap-4">
          {data.thresholds.map((t) => (
            <label key={t.key}>{t.label}
              <input type="number" min="1" className="input-base mt-1 !w-40" defaultValue={t.amountInr}
                onBlur={(e) => Number(e.target.value) !== t.amountInr && save({ type: "threshold", key: t.key, amountInr: Number(e.target.value) })} />
            </label>
          ))}
        </div>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-base font-semibold">Extra steps by expense head</h2>
        {data.heads.map((h) => (
          <div key={h.code} className="flex flex-wrap items-center gap-4 border-b border-slate-200 py-2 dark:border-slate-700">
            <span className="w-56 font-medium">{h.label}</span>
            {SWITCHES.map(([field, key, text]) => (
              <label key={field} className="flex items-center gap-2">
                <input type="checkbox" checked={h[key]} onChange={(e) => save({ type: "head", code: h.code, field, value: e.target.checked })} />
                {text}
              </label>
            ))}
          </div>
        ))}
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-base font-semibold">Exchange rates (INR for one unit)</h2>
        <div className="flex flex-wrap gap-4">
          {["USD", "EUR"].map((c) => (
            <label key={c}>{c}
              <input type="number" min="0.01" step="0.01" placeholder="Not set" className="input-base mt-1 !w-40" defaultValue={data.fx.find((f) => f.currency === c)?.rateToInr ?? ""}
                onBlur={(e) => Number(e.target.value) > 0 && Number(e.target.value) !== data.fx.find((f) => f.currency === c)?.rateToInr && save({ type: "fx", currency: c, rate: Number(e.target.value) })} />
            </label>
          ))}
        </div>
        <p className="mt-2 text-slate-500">A currency without a rate cannot be chosen on the request form.</p>
      </section>
    </div>
  );
}
