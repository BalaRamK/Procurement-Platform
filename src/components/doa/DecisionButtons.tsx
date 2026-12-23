"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/base-path";
import { Icon } from "./ui";

/** Approve, send back or reject, for whoever's turn it is. Sits at the bottom of the request, always in view. */
export function DecisionButtons({ ticketId, board, className = "" }: { ticketId: string; board: boolean; className?: string }) {
  const router = useRouter();
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(decision: "approve" | "reject" | "redo") {
    if (decision !== "approve" && !remarks.trim()) {
      document.getElementById("decision-note")?.focus();
      return setError("Add a note first, so the requester knows why.");
    }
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
    setRemarks("");
    window.dispatchEvent(new Event("inbox-changed"));
    router.refresh();
  }

  return (
    <div className={`sticky bottom-0 z-10 border-t border-[#DCDFE6] bg-white ${className}`}>
      {board && <p className="mb-2 text-[13px] text-[#566074]">Attach the Board resolution under Files on the full request, then confirm it.</p>}
      {error && <p role="alert" className="mb-2 text-[13px] text-[#B42318]">{error}</p>}
      <div className="grid grid-cols-2 gap-2.5 md:flex md:items-center">
        <input id="decision-note" aria-label="Note" className="input-base col-span-2 md:min-w-0 md:flex-1" placeholder="Add a note. Needed to reject or send back." aria-invalid={!!error && !remarks.trim()} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        <button type="button" className="btn-danger max-md:order-2 max-md:!min-h-[48px]" disabled={busy} onClick={() => send("reject")}>Reject</button>
        <button type="button" className="btn-secondary max-md:order-1 max-md:col-span-2" disabled={busy} onClick={() => send("redo")}>Reject and redo details</button>
        <button type="button" data-approve="" className="btn-success max-md:order-3 max-md:!min-h-[48px]" disabled={busy} onClick={() => send("approve")}><Icon name="check" />{board ? "Confirm resolution" : "Approve"}</button>
      </div>
    </div>
  );
}
