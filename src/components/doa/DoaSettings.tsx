"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/base-path";
import { TEAM_NAMES } from "@/types/db";
import { PersonPicker } from "./PersonPicker";
import { dateTime } from "./ui";

type Data = {
  positions: { code: string; label: string }[];
  holders: { id: string; positionCode: string; isAlternate: boolean; team: string | null; name: string | null; email: string }[];
  users: { id: string; name: string | null; email: string }[];
  thresholds: { key: string; label: string; amountInr: number }[];
  heads: { code: string; label: string; legacyL1Enabled: boolean; legacyCdoEnabled: boolean; procurementHeadReview: boolean }[];
  fx: { currency: string; rateToInr: number }[];
  history: { id: string; changedAt: string; who: string; subject: string; oldValue: string | null; newValue: string | null }[];
};

type Added = { position: string; userId: string; alternate: boolean; team: string | null };

const SWITCHES = [
  ["legacy_l1_enabled", "legacyL1Enabled", "L1 manager first"],
  ["legacy_cdo_enabled", "legacyCdoEnabled", "CDO after CFO"],
  ["procurement_head_review", "procurementHeadReview", "Procurement head with FC"],
] as const;

export function DoaSettings() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  // new holders are added for this team; empty means all teams
  const [team, setTeam] = useState("");
  // what has been changed on screen and not yet saved
  const [added, setAdded] = useState<Added[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [switches, setSwitches] = useState<Record<string, boolean>>({});
  const [rates, setRates] = useState<Record<string, string>>({});

  const load = () =>
    apiFetch("/api/admin/doa")
      .then(async (r) => (r.ok ? setData(await r.json()) : setError("Could not load the settings. Have the DoA migrations been run?")))
      .catch(() => setError("Could not load the settings."));
  useEffect(() => {
    void load();
  }, []);

  // only what differs from what is stored counts as a change
  const changes: unknown[] = !data ? [] : [
    ...removed.map((id) => ({ type: "removeHolder", id })),
    ...added.map((a) => ({ type: "addHolder", ...a })),
    ...data.thresholds.filter((t) => t.key in limits && Number(limits[t.key]) !== t.amountInr).map((t) => ({ type: "threshold", key: t.key, amountInr: Number(limits[t.key]) })),
    ...data.heads.flatMap((h) => SWITCHES.filter(([field, key]) => `${h.code}.${field}` in switches && switches[`${h.code}.${field}`] !== h[key])
      .map(([field]) => ({ type: "head", code: h.code, field, value: switches[`${h.code}.${field}`] }))),
    ...["USD", "EUR"].filter((c) => rates[c] && Number(rates[c]) !== data.fx.find((f) => f.currency === c)?.rateToInr).map((c) => ({ type: "fx", currency: c, rate: Number(rates[c]) })),
  ];
  const dirty = changes.length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function cancel() {
    setAdded([]);
    setRemoved([]);
    setLimits({});
    setSwitches({});
    setRates({});
    setError("");
  }

  /** Any edit clears the last "Saved". */
  const edit = <T,>(set: (next: (previous: T) => T) => void, next: (previous: T) => T) => {
    setSaved("");
    set(next);
  };

  async function save() {
    if (Object.values(limits).some((v) => !(Number(v) > 0))) return setError("Every amount limit must be a number above zero.");
    if (Object.values(rates).some((v) => v !== "" && !(Number(v) > 0))) return setError("An exchange rate must be a number above zero.");
    setBusy(true);
    setError("");
    const res = await apiFetch("/api/admin/doa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "save", changes }) });
    if (!res.ok) {
      setBusy(false);
      return setError((await res.json().catch(() => ({}))).error ?? "That did not work.");
    }
    await load();
    cancel();
    setBusy(false);
    setSaved("Saved.");
  }

  if (!data) return <p className="text-sm">{error || "Loading…"}</p>;
  const person = (id: string) => data.users.find((u) => u.id === id)?.name ?? data.users.find((u) => u.id === id)?.email ?? id;
  // the address tells two people with the same name apart
  const people = data.users.map((u) => ({ id: u.id, name: u.name ? `${u.name} (${u.email})` : u.email }));
  const suffix = (alternate: boolean, t: string | null) => `${alternate ? " (alternate)" : ""}${t ? ` [${t.replace(/_/g, " ")}]` : ""}`;

  return (
    <div className="space-y-6 text-sm">
      <h1 className="text-xl font-semibold">Approval limits and approvers</h1>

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
              {data.holders.filter((h) => h.positionCode === p.code).map((h) => {
                const going = removed.includes(h.id);
                const name = h.name ?? h.email;
                return (
                  <span key={h.id} className="rounded-md bg-slate-100 px-2 py-1 dark:bg-slate-800">
                    <span className={going ? "line-through opacity-60" : ""}>{name}{suffix(h.isAlternate, h.team)}</span>{" "}
                    <button type="button" aria-label={going ? `Keep ${name} in ${p.label}` : `Remove ${name} from ${p.label}`} className="inline-flex min-h-6 min-w-6 items-center justify-center"
                      onClick={() => edit(setRemoved, (ids: string[]) => (going ? ids.filter((id) => id !== h.id) : ids.concat(h.id)))}>{going ? "Undo" : "×"}</button>
                  </span>
                );
              })}
              {added.filter((a) => a.position === p.code).map((a) => (
                <span key={`${a.userId}-${a.alternate}-${a.team}`} className="rounded-md bg-amber-100 px-2 py-1 dark:bg-amber-900">
                  {person(a.userId)}{suffix(a.alternate, a.team)}, not saved{" "}
                  <button type="button" aria-label={`Do not add ${person(a.userId)} to ${p.label}`} className="inline-flex h-6 w-6 items-center justify-center" onClick={() => edit(setAdded, (list: Added[]) => list.filter((x) => x !== a))}>×</button>
                </span>
              ))}
              {(["Add holder", "Add alternate"] as const).map((text) => (
                <PersonPicker key={text} label={`${text} for ${p.label}`} placeholder={`${text}…`} className="input-base !w-52" people={people}
                  onPick={(userId) => {
                    // adding someone who is already there for this team does nothing
                    edit(setAdded, (list: Added[]) => list.some((x) => x.position === p.code && x.userId === userId && x.team === (team || null)) ? list
                      : list.concat({ position: p.code, userId, alternate: text === "Add alternate", team: team || null }));
                  }} />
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
              <input type="number" min="1" className="input-base mt-1 !w-40" value={limits[t.key] ?? String(t.amountInr)}
                onChange={(e) => edit(setLimits, (l: Record<string, string>) => ({ ...l, [t.key]: e.target.value }))} />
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
                <input type="checkbox" checked={switches[`${h.code}.${field}`] ?? h[key]} onChange={(e) => edit(setSwitches, (v: Record<string, boolean>) => ({ ...v, [`${h.code}.${field}`]: e.target.checked }))} />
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
              <input type="number" min="0.01" step="0.01" placeholder="Not set" className="input-base mt-1 !w-40" value={rates[c] ?? String(data.fx.find((f) => f.currency === c)?.rateToInr ?? "")}
                onChange={(e) => edit(setRates, (v: Record<string, string>) => ({ ...v, [c]: e.target.value }))} />
            </label>
          ))}
        </div>
        <p className="mt-2 text-slate-500">A currency without a rate cannot be chosen on the request form.</p>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-base font-semibold">Change history</h2>
        {data.history.length === 0 ? <p className="text-slate-500">Nothing has been changed yet.</p> : (
          <ul className="max-h-80 overflow-y-auto">
            {data.history.map((h) => (
              <li key={h.id} className="border-b border-slate-200 py-2 last:border-b-0 dark:border-slate-700">
                <p className="font-medium">{h.subject}</p>
                <p>{h.oldValue === null ? `Added ${h.newValue}` : h.newValue === null ? `Removed ${h.oldValue}` : `${h.oldValue} changed to ${h.newValue}`}</p>
                <p className="text-slate-500">{h.who} · {dateTime(h.changedAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="q-glass card sticky bottom-0 z-10 flex flex-wrap items-center gap-3 p-4">
        <p role="status" className="mr-auto">{dirty ? `${changes.length} unsaved change${changes.length > 1 ? "s" : ""}` : saved || "No changes"}</p>
        {error && <p role="alert" className="w-full text-red-600 sm:w-auto">{error}</p>}
        <button type="button" className="btn-secondary" disabled={!dirty || busy} onClick={cancel}>Cancel</button>
        <button type="button" className="btn-primary" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : "Save changes"}</button>
      </div>
      {removed.length > 0 && <p className="text-slate-500">Saving moves waiting requests to the remaining holders.</p>}
    </div>
  );
}
