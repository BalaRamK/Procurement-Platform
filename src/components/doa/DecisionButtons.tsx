"use client";

import { useRef, useState } from "react";
import { Icon, shortStep } from "./ui";
import { useSend } from "./useSend";
import { toast } from "./Toast";

type Props = {
  ticketId: string; requestId: string | null; requester: string; amount: string;
  /** Ask once before approving, because the amount is large. */
  large: boolean;
  board: boolean;
  /** This person is the Finance Controller, who confirms the budget status. */
  finance: boolean;
  budget: string | null;
  className?: string;
};

type Box = "reject" | "redo" | "ask";

const ASK: Record<Box, { label: string; button: string }> = {
  reject: { label: "Why are you rejecting it? The requester will see this. A rejected request cannot be resubmitted.", button: "Reject request" },
  redo: { label: "What needs correcting? The requester will see this.", button: "Send back" },
  ask: { label: "Your question. The request stays with you while they answer.", button: "Send question" },
};

/** Approve, send back or reject, for whoever's turn it is. Sits at the bottom of the request, always in view. */
export function DecisionButtons({ ticketId, requestId, requester, amount, large, board, finance, budget, className = "" }: Props) {
  const { send, busy, error, setError } = useSend();
  const [box, setBox] = useState<Box | null>(null);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState("");
  // a second tap arrives before the button has had time to grey out
  const sending = useRef(false);
  const name = requestId ?? "The request";

  function open(next: Box) {
    setError("");
    setBox(next);
  }

  async function decide(decision: "approve" | "reject" | "redo", remarks: string) {
    if (sending.current) return;
    sending.current = true;
    const result = await send<{ waiting: string[] }>(`/api/doa/requests/${ticketId}/decision`, { decision, remarks, budget: finance && confirmed ? confirmed : undefined });
    sending.current = false;
    if (!result) return;
    setBox(null);
    setText("");
    setNote("");
    if (decision === "reject") toast(`${name} rejected. ${requester} has been told.`);
    else if (decision === "redo") toast(`${name} sent back to ${requester}.`);
    else toast(result.waiting.length > 0 ? `${name} approved. Now waiting for ${result.waiting.map(shortStep).join(" and ")}.` : `${name} is fully approved and with the Procurement Team.`);
  }

  function approve() {
    if (finance && !confirmed) return setError("Choose whether this is budgeted before approving.");
    if (large && !window.confirm(`Approve ${amount}?`)) return;
    void decide("approve", note);
  }

  async function submitBox(e: React.FormEvent) {
    e.preventDefault();
    if (!box || !text.trim()) return;
    if (box !== "ask") return decide(box, text);
    const sent = await send(`/api/requests/${ticketId}/comments`, { body: text.trim() });
    if (!sent) return;
    setBox(null);
    setText("");
    toast(`Question sent to ${requester}.`);
  }

  return (
    <div className={`q-glass sticky bottom-0 z-10 space-y-2.5 border-t border-[#DCDFE6] bg-white ${className}`}>
      {board && <p className="text-[13px] text-[#566074]">Attach the Board resolution under Files on the full request, then confirm it.</p>}
      {finance && !box && (
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px]">
          <legend className="float-left mr-3 font-medium">Is it budgeted? <span className="font-normal text-[#566074]">The requester said {budget === "UNBUDGETED" ? "no" : "yes"}.</span></legend>
          {[["BUDGETED", "Budgeted"], ["UNBUDGETED", "Unbudgeted"]].map(([v, label]) => (
            <label key={v} className="flex min-h-8 items-center gap-1.5"><input type="radio" name="budget" className="accent-[#050404]" checked={confirmed === v} onChange={() => { setConfirmed(v); setError(""); }} />{label}</label>
          ))}
        </fieldset>
      )}
      {error && <p role="alert" className="text-[13px] text-[#B42318]">{error}</p>}
      {box ? (
        <form onSubmit={submitBox} className="space-y-2.5">
          <label className="block text-[13px] font-medium text-[#2B2F3A]">{ASK[box].label}
            <textarea id="decision-note" autoFocus required maxLength={2000} className="input-base mt-1.5 min-h-[72px]" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="flex justify-end gap-2.5">
            <button type="button" className="btn-secondary" onClick={() => { setBox(null); setError(""); }}>Cancel</button>
            <button type="submit" className={box === "reject" ? "btn-danger" : "btn-primary"} disabled={busy}>{busy ? "Sending…" : ASK[box].button}</button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <input aria-label="Note with your approval" className="input-base min-w-0 flex-1 basis-[220px] max-md:hidden" maxLength={2000} placeholder="Note with your approval (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="button" className="q-link text-[13px]" onClick={() => open("ask")}>Ask a question without sending it back</button>
          </div>
          <div className="flex gap-2.5 md:justify-end">
            <button type="button" data-reject="" className="btn-danger flex-1 md:flex-none max-md:!min-h-[48px] max-md:!px-2" disabled={busy} onClick={() => open("reject")}>Reject</button>
            <button type="button" data-sendback="" className="btn-secondary flex-1 md:flex-none max-md:!min-h-[48px] max-md:!px-2" disabled={busy} onClick={() => open("redo")}>Send back</button>
            <button type="button" data-approve="" className="btn-success flex-[2] md:flex-none max-md:!min-h-[48px] max-md:!px-2" disabled={busy} onClick={approve}>
              <Icon name="check" />{busy ? "Working…" : board ? "Confirm resolution" : `Approve ${amount}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
