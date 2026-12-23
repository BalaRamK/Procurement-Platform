"use client";
import { apiFetch } from "@/lib/base-path";

import { useState } from "react";

export type TeamRoutingRow = {
  team: string;
  label: string;
  deptHeads: string[];
  l1Approvers: string[];
  skip: boolean;
  /** Set for teams with a fixed flow that cannot be changed here. */
  fixedFlow?: string;
};

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item));

export function ApprovalRoutingSettings({ rows }: { rows: TeamRoutingRow[] }) {
  const initial = rows.filter((row) => row.skip).map((row) => row.team);
  const [skipTeams, setSkipTeams] = useState<string[]>(initial);
  const [savedTeams, setSavedTeams] = useState<string[]>(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const dirty = !sameSet(skipTeams, savedTeams);

  function toggle(team: string) {
    setMessage(null);
    setSkipTeams((prev) => (prev.includes(team) ? prev.filter((item) => item !== team) : [...prev, team]));
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiFetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ skip_l1_teams: skipTeams.join(",") }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "Could not save the setting.");
      }
      setSavedTeams(skipTeams);
      setMessage({ ok: true, text: "Saved. It applies to requests submitted from now on." });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Could not save the setting." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((row) => {
          const on = skipTeams.includes(row.team);
          const noDeptHead = row.deptHeads.length === 0;
          return (
            <section key={row.team} className="card border border-white/25 p-4 shadow-lg shadow-slate-950/5 dark:border-white/10">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{row.label}</h2>
              <dl className="mt-3 space-y-1 text-sm">
                <div className="flex gap-2">
                  <dt className="w-28 shrink-0 text-slate-500 dark:text-slate-300">L1 approver</dt>
                  <dd className="text-slate-800 dark:text-slate-100">{row.l1Approvers.length > 0 ? row.l1Approvers.join(", ") : "None assigned"}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-28 shrink-0 text-slate-500 dark:text-slate-300">Dept Head</dt>
                  <dd className="text-slate-800 dark:text-slate-100">{row.deptHeads.length > 0 ? row.deptHeads.join(", ") : "None assigned"}</dd>
                </div>
              </dl>
              {row.fixedFlow ? (
                <p className="mt-4 rounded-2xl border border-white/30 bg-white/35 p-3 text-sm text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                  {row.fixedFlow}
                </p>
              ) : (
                <label className="mt-4 flex items-start gap-3 rounded-2xl border border-white/30 bg-white/35 p-3 text-sm dark:border-white/10 dark:bg-white/5">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(row.team)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500/30"
                  />
                  <span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Skip L1 approval</span>
                    <span className="mt-0.5 block text-slate-500 dark:text-slate-300">
                      New and re-raised requests go straight to the Department Head.
                    </span>
                  </span>
                </label>
              )}
              {on && noDeptHead && (
                <p className="mt-3 rounded-xl border border-amber-300/60 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-100">
                  This team has no active Department Head, so requests will still go to L1 until one is assigned.
                </p>
              )}
            </section>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={saving || !dirty} className="btn-primary disabled:opacity-50">
          {saving ? "Saving..." : "Save changes"}
        </button>
        {process.env.NEXT_PUBLIC_DOA_ENABLED === "true" && (
          <button type="button" onClick={() => { setSkipTeams(savedTeams); setMessage(null); }} disabled={saving || !dirty} className="btn-secondary disabled:opacity-50">
            Cancel
          </button>
        )}
        {message && (
          <p role="status" className={`text-sm ${message.ok ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}`}>
            {message.text}
          </p>
        )}
      </div>
    </div>
  );
}
