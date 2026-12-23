"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/base-path";

type Props = {
  ticketId: string;
  steps: { key: string; label: string; holder: string | null }[];
  people: { id: string; name: string }[];
};

/** For Super Admins: hand a step that has not been decided to someone else. */
export function ReassignStep({ ticketId, steps, people }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [stepKey, setStepKey] = useState("");
  const [userId, setUserId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) {
    return <button type="button" className="btn-secondary" onClick={() => { setStepKey(steps[0].key); setOpen(true); }}>Reassign approver</button>;
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await apiFetch(`/api/doa/requests/${ticketId}/reassign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stepKey, userId, reason }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? "That did not work.");
    setOpen(false);
    setUserId("");
    setReason("");
    window.dispatchEvent(new Event("inbox-changed"));
    router.refresh();
  }

  return (
    <form onSubmit={send} className="card flex flex-wrap items-end gap-3 p-4 text-[13.5px]">
      <label className="min-w-[180px] flex-1">Step
        <select className="input-base mt-1" value={stepKey} onChange={(e) => setStepKey(e.target.value)}>
          {steps.map((s) => <option key={s.key} value={s.key}>{s.label}{s.holder ? ` (now ${s.holder})` : ""}</option>)}
        </select>
      </label>
      <label className="min-w-[180px] flex-1">New approver
        <select className="input-base mt-1" required value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">Choose a person</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="min-w-[220px] flex-[2]">Reason
        <input className="input-base mt-1" required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <button type="submit" className="btn-primary" disabled={busy}>Reassign</button>
      <button type="button" className="btn-secondary" onClick={() => { setOpen(false); setError(""); }}>Cancel</button>
      {error && <p role="alert" className="w-full text-[#B42318]">{error}</p>}
    </form>
  );
}
