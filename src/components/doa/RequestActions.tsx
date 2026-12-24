"use client";

/** The things to do with a request besides approving it: remind, copy, print, withdraw, order, receive. */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/base-path";
import { money } from "./ui";
import { ReassignStep } from "./ReassignStep";
import { useSend } from "./useSend";

const actionPath = (ticketId: string) => `/api/doa/requests/${ticketId}/action`;
const label = "block text-[13px] font-medium text-[#2B2F3A]";

function Problem({ text }: { text: string }) {
  return text ? <p role="alert" className="text-[13px] text-[#B42318]">{text}</p> : null;
}

type MenuProps = {
  ticketId: string; canRemind: boolean; canCopy: boolean; canWithdraw: boolean; canDelete: boolean;
  reassign: Omit<React.ComponentProps<typeof ReassignStep>, "ticketId" | "onClose"> | null;
};

export function RequestMenu({ ticketId, canRemind, canCopy, canWithdraw, canDelete, reassign }: MenuProps) {
  const { send, busy, error } = useSend();
  const router = useRouter();
  const [moving, setMoving] = useState(false);
  const [problem, setProblem] = useState("");

  async function deleteDraft() {
    if (!window.confirm("Delete this draft? It was never submitted, and cannot be brought back.")) return;
    const res = await apiFetch(`/api/requests/${ticketId}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setProblem((await res?.json().catch(() => ({})))?.error ?? "The draft could not be deleted.");
    router.push("/dashboard");
    router.refresh();
  }
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [reminded, setReminded] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const item = "block w-full rounded-md px-3 py-2.5 text-left text-[13.5px] hover:bg-[#F7F8FA]";
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {canRemind && (
          <button type="button" className="btn-secondary" disabled={busy || reminded} onClick={async () => { if (await send(actionPath(ticketId), { action: "remind" })) setReminded(true); }}>
            {reminded ? "Reminder sent" : "Remind approver"}
          </button>
        )}
        <div ref={menu} className="relative">
          <button type="button" className="btn-secondary" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>More ▾</button>
          {open && (
            <div className="absolute left-0 top-full z-30 mt-1 w-60 rounded-lg border border-[#DCDFE6] bg-white p-1.5 shadow-[0_8px_24px_rgba(16,24,40,.14)] sm:left-auto sm:right-0">
              {canCopy && <Link className={item} href={`/requests/new?copy=${ticketId}`}>Copy as a new request</Link>}
              <Link className={item} href={`/requests/${ticketId}/record`}>Print approval record</Link>
              {reassign && <button type="button" className={item} onClick={() => { setOpen(false); setMoving(true); }}>Reassign approver</button>}
              {canDelete && <button type="button" className={`${item} text-[#B42318]`} onClick={() => { setOpen(false); void deleteDraft(); }}>Delete draft</button>}
              {canWithdraw && <button type="button" className={`${item} text-[#B42318]`} onClick={() => { setOpen(false); setAsking(true); }}>Withdraw request</button>}
            </div>
          )}
        </div>
      </div>
      {!asking && <Problem text={error || problem} />}
      {moving && reassign && <ReassignStep ticketId={ticketId} {...reassign} onClose={() => setMoving(false)} />}
      {asking && (
        <form className="card w-full space-y-3 p-4" onSubmit={async (e) => { e.preventDefault(); if (await send(actionPath(ticketId), { action: "withdraw", reason })) setAsking(false); }}>
          <label className={label}>Why are you withdrawing it? The approvers will see this.
            <textarea autoFocus required className="input-base mt-1.5 min-h-[72px]" maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <p className="text-[13px] text-[#566074]">The request is kept, with its history, and cannot be restarted. You can copy it as a new one.</p>
          <Problem text={error} />
          <div className="flex gap-2">
            <button type="submit" className="btn-danger" disabled={busy}>{busy ? "Withdrawing…" : "Withdraw request"}</button>
            <button type="button" className="btn-secondary" onClick={() => setAsking(false)}>Keep it</button>
          </div>
        </form>
      )}
    </>
  );
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

type OrderProps = {
  ticketId: string; currency: string; approved: number | null; margin: number; canRecheck: boolean;
  saved: { supplier: string; number: string; orderDate: string; expectedDate: string; amount: string };
};

export function RecordOrder({ ticketId, currency, approved, margin, canRecheck, saved }: OrderProps) {
  const { send, busy, error, setError } = useSend();
  const [form, setForm] = useState({ ...saved, orderDate: saved.orderDate || today() });
  const [files, setFiles] = useState<File[]>([]);
  const amount = Number(form.amount.replace(/,/g, ""));
  const extra = approved == null ? 0 : amount - approved;
  const over = canRecheck && approved != null && amount > approved * (1 + margin) + 0.005;
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(amount > 0)) return setError("Enter the final amount as a number.");
    if (files.length > 0) {
      const upload = new FormData();
      files.forEach((f) => upload.append("files", f));
      const res = await apiFetch(`/api/requests/${ticketId}/attachments`, { method: "POST", body: upload }).catch(() => null);
      if (!res?.ok) return setError((await res?.json().catch(() => ({})))?.error ?? "The file could not be uploaded, so the order was not recorded.");
      setFiles([]);
    }
    await send(actionPath(ticketId), { action: "order", ...form, amount });
  }

  return (
    <form id="order" onSubmit={submit} className="card space-y-4 p-5">
      <div><h2>Record the order</h2><p className="text-[13px] text-[#566074]">{approved == null ? "No approved amount is recorded." : `Approved for ${money(approved, currency)}`}</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Supplier<input required className="input-base mt-1.5" value={form.supplier} onChange={set("supplier")} /></label>
        <label className={label}>Order number<input required className="input-base mt-1.5" value={form.number} onChange={set("number")} /></label>
        <label className={label}>Order date<input required type="date" className="input-base mt-1.5" value={form.orderDate} onChange={set("orderDate")} /></label>
        <label className={label}>Expected delivery<input required type="date" className="input-base mt-1.5" value={form.expectedDate} onChange={set("expectedDate")} /></label>
        <label className={`${label} sm:col-span-2`}>Final amount, with tax and freight ({currency})
          <input required inputMode="decimal" className="input-base mt-1.5" value={form.amount} onChange={set("amount")} />
        </label>
      </div>
      {over ? <p role="status" className="rounded-md bg-[#FFF3DB] px-3 py-2.5 text-[13.5px] text-[#8A5300]"><strong>{money(extra, currency)} more than approved.</strong> It goes back for approval before the order can be placed.</p>
        : amount > 0 && approved != null && <p className="text-[13.5px] text-[#17663A]">{extra <= 0 ? "Within the approved amount." : `${money(extra, currency)} more than approved, within the ${Math.round(margin * 100)}% allowed.`}</p>}
      <label className={label}>Attach the order or the supplier&apos;s confirmation
        <input type="file" multiple className="mt-2 block w-full text-[13px] font-normal" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
      </label>
      <Problem text={error} />
      <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Working…" : over ? "Send for approval" : "Place order"}</button>
    </form>
  );
}

export function MarkDelivered({ ticketId }: { ticketId: string }) {
  const { send, busy, error } = useSend();
  return (
    <div className="space-y-2">
      <button type="button" className="btn-primary" disabled={busy} onClick={() => send(`/api/requests/${ticketId}`, { action: "mark_delivered" }, "PATCH")}>{busy ? "Working…" : "Mark as delivered"}</button>
      <Problem text={error} />
    </div>
  );
}

export function Receipt({ ticketId }: { ticketId: string }) {
  const { send, busy, error } = useSend();
  const [wrong, setWrong] = useState(false);
  const [note, setNote] = useState("");

  if (wrong) {
    return (
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await send(actionPath(ticketId), { action: "problem", note })) setWrong(false); }}>
        <label className={label}>What is missing or damaged? The Procurement Team will see this.
          <textarea autoFocus required className="input-base mt-1.5 min-h-[72px]" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <Problem text={error} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Sending…" : "Report the problem"}</button>
          <button type="button" className="btn-secondary" onClick={() => setWrong(false)}>Cancel</button>
        </div>
      </form>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => send(`/api/requests/${ticketId}`, { action: "confirm_receipt" }, "PATCH")}>{busy ? "Working…" : "Confirm received and close"}</button>
        <button type="button" className="btn-secondary" onClick={() => setWrong(true)}>Something is missing or damaged</button>
      </div>
      <p className="text-[13px] text-[#566074]">If you do not answer, you are reminded, and the request closes after a week.</p>
      <Problem text={error} />
    </div>
  );
}
