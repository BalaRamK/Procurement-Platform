"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/base-path";

export function DecisionButtons({ ticketId, board }: { ticketId: string; board: boolean }) {
  const router = useRouter();
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(decision: "approve" | "reject" | "redo") {
    if (decision !== "approve" && !remarks.trim()) return setError("Add a remark first.");
    if (decision === "reject" && !window.confirm("Reject the whole request? It cannot be re-submitted.")) return;
    setBusy(true);
    setError("");
    const res = await apiFetch(`/api/doa/requests/${ticketId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, remarks }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? "That did not work.");
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {board && <p className="text-sm">Attach the Board resolution below, then confirm it.</p>}
      <label className="block text-sm font-semibold">
        Remarks <span className="font-normal text-slate-500">(required to reject or send back)</span>
        <textarea className="input-base mt-1 min-h-[80px] font-normal" aria-invalid={!!error && !remarks.trim()} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button type="button" className="btn-success" disabled={busy} onClick={() => send("approve")}>{board ? "Confirm resolution" : "Approve"}</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => send("redo")}>Reject and redo details</button>
        <button type="button" className="btn-danger" disabled={busy} onClick={() => send("reject")}>Reject</button>
      </div>
    </div>
  );
}
