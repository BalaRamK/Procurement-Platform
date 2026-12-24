"use client";

import { useEffect, useState } from "react";
import { words } from "@/components/doa/ui";
import { apiFetch } from "@/lib/base-path";

type Absence = { id: string; fromDate: string; toDate: string };
type Cover = { position: string; team: string | null; alternates: string | null };

/** A person's own away dates. While away, their alternate is told about waiting approvals. */
export default function AwayPage() {
  const [rows, setRows] = useState<Absence[]>([]);
  const [cover, setCover] = useState<Cover[] | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");

  const load = () =>
    apiFetch("/api/doa/absence")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setRows(d.absences);
        setCover(d.cover);
      })
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch("/api/doa/absence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from, to }) });
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? "That did not work.");
    setError("");
    setFrom("");
    setTo("");
    void load();
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-xl font-semibold">Away dates</h1>
      {cover?.length === 0 && <p className="text-sm text-slate-500">You are not the main approver for any position, so nobody needs to be told when you are away.</p>}
      {!!cover?.length && (
        <div className="space-y-2 text-sm">
          <p className="text-slate-500">When your away dates start, your alternate gets an email and is told about approvals waiting for you.</p>
          <ul className="card divide-y divide-slate-200 dark:divide-slate-700">
            {cover.map((c) => (
              <li key={`${c.position}-${c.team}`} className="flex flex-wrap justify-between gap-x-4 gap-y-1 p-4">
                <span className="font-medium">{c.position}{c.team ? `, ${words(c.team)}` : ""}</span>
                {c.alternates ? <span>{c.alternates}</span> : <span className="text-red-700">No alternate. Nobody will be told; ask an administrator to add one.</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <form onSubmit={add} className="card flex flex-wrap items-end gap-3 p-4 text-sm">
        <label>From<input type="date" required className="input-base mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" required className="input-base mt-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button className="btn-primary">Add</button>
        {error && <p role="alert" className="w-full text-red-600">{error}</p>}
      </form>
      <ul className="card divide-y divide-slate-200 text-sm dark:divide-slate-700">
        {rows.length === 0 && <li className="p-4 text-slate-500">No away dates.</li>}
        {rows.map((r) => (
          <li key={r.id} className="flex justify-between p-4">
            <span>{r.fromDate} to {r.toDate}</span>
            <button type="button" className="text-red-600" onClick={() => apiFetch(`/api/doa/absence?id=${r.id}`, { method: "DELETE" }).then(load)}>Remove</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
