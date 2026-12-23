"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/base-path";
import { PRIORITIES, TEAM_NAMES } from "@/types/db";
import { Icon, money, words } from "./ui";

type Item = { name: string; quantity: string; price: string; supplier: string; isCharge: boolean };
export type DoaFormValues = {
  ticketId?: string; title: string; department: string; description: string; needByDate: string; priority: string;
  teamName: string; expenseHead: string; budget: string; legalDocuments: boolean; currency: string; items: Item[];
};
type Step = { key: string; label: string; group: string | null; status: string; person: string | null };

const emptyItem = (): Item => ({ name: "", quantity: "1", price: "", supplier: "", isCharge: false });
export const emptyDoaForm: DoaFormValues = {
  title: "", department: "", description: "", needByDate: "", priority: "MEDIUM", teamName: "", expenseHead: "",
  budget: "BUDGETED", legalDocuments: false, currency: "INR", items: [emptyItem()],
};

export function DoaRequestForm({ initial = emptyDoaForm, userTeam, returnNote }: { initial?: DoaFormValues; userTeam: string | null; returnNote?: string | null }) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [heads, setHeads] = useState<{ code: string; label: string }[]>([]);
  const [currencies, setCurrencies] = useState(["INR"]);
  const [route, setRoute] = useState<{ totalInr: number; steps: Step[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    apiFetch("/api/doa/options")
      .then((r) => r.json())
      .then((d) => {
        setHeads(d.heads ?? []);
        setCurrencies(d.currencies ?? ["INR"]);
      })
      .catch(() => setError("Could not load the form options."));
  }, []);

  const set = <K extends keyof DoaFormValues>(key: K, value: DoaFormValues[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setRoute(null);
  };
  const setItem = (index: number, patch: Partial<Item>) => set("items", form.items.map((it, i) => (i === index ? { ...it, ...patch } : it)));

  const body = () => ({
    ...form,
    teamName: form.teamName || undefined,
    items: form.items.map((i) => ({ name: i.name, quantity: Number(i.quantity), price: Number(i.price), supplier: i.supplier || undefined, isCharge: i.isCharge })),
  });
  const total = form.items.reduce((sum, i) => sum + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);

  async function post(url: string, extra: Record<string, unknown> = {}) {
    const res = await apiFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body(), ...extra }) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  }

  /** Saves the draft and sends its files. Returns its id, or null after showing what went wrong. */
  async function save() {
    setError("");
    setBusy(true);
    const { ok, data } = await post("/api/doa/requests", { saveOnly: true });
    if (data.id) setForm((f) => ({ ...f, ticketId: data.id }));
    if (!ok) return fail(data.error ?? "The request could not be saved.");
    if (files.length > 0) {
      const upload = new FormData();
      files.forEach((f) => upload.append("files", f));
      const res = await apiFetch(`/api/requests/${data.id}/attachments`, { method: "POST", body: upload });
      if (!res.ok) return fail((await res.json().catch(() => ({}))).error ?? "The files could not be uploaded, so the request was not submitted.");
      setFiles([]);
    }
    return data.id as string;
  }

  function fail(message: string) {
    setBusy(false);
    setError(message);
    return null;
  }

  function open(id: string) {
    router.push(`/requests/${id}`);
    router.refresh();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // save first and upload, so approvers never see a request before its quotes and documents
    const id = await save();
    if (!id) return;
    const { ok, data } = await post("/api/doa/requests", { ticketId: id });
    if (!ok) return void fail(data.error ?? "The request could not be submitted.");
    open(data.id);
  }

  async function saveDraft() {
    if (!formRef.current?.reportValidity()) return;
    const id = await save();
    if (id) open(id);
  }

  // the approvers follow from the expense head, budget, documents and amount, so work them out as soon as those are known
  const routeInput = JSON.stringify([form.expenseHead, form.budget, form.legalDocuments, form.currency, form.teamName, form.items.map((i) => [i.price, i.quantity, i.isCharge])]);
  const canRoute = !!form.expenseHead && (!!userTeam || !!form.teamName) && form.items.every((i) => i.name.trim() && Number(i.price) > 0 && Number(i.quantity) > 0);
  useEffect(() => {
    if (!canRoute) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const { ok, data } = await post("/api/doa/preview").catch(() => ({ ok: false, data: null }));
      if (ok && !stale) setRoute(data);
    }, 600);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeInput, canRoute]);

  const label = "block text-[13px] font-medium text-[#2B2F3A]";
  const section = (n: number, title: string, note: string) => (
    <div className="mb-5 flex items-start gap-3">
      <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FFEDE6] text-[13px] font-semibold text-[#B8360F]">{n}</span>
      <div><h2>{title}</h2><p className="text-[13px] text-[#566074]">{note}</p></div>
    </div>
  );
  const dot: Record<string, string> = { COVERED: "bg-[#050404]", SKIPPED_REQUESTER: "border-2 border-[#C3C8D2]" };

  return (
    <form ref={formRef} onSubmit={submit} className="mx-auto max-w-[1180px]">
      <h1 className="mb-5">{initial.ticketId ? "Correct and resubmit" : "New purchase request"}</h1>
      {returnNote && <p className="mb-5 rounded-md bg-[#FEE8E6] px-4 py-3 text-[13.5px] text-[#B42318]"><span className="font-semibold">Sent back with: </span>{returnNote}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <section className="card p-5 sm:p-6">
            {section(1, "Request details", "What you need, and which budget it comes from.")}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={`${label} sm:col-span-2`}>Title
                <input className="input-base mt-1.5" required value={form.title} onChange={(e) => set("title", e.target.value)} />
              </label>
              <label className={label}>Expense head
                <select className="input-base mt-1.5" required value={form.expenseHead} onChange={(e) => set("expenseHead", e.target.value)}>
                  <option value="">Choose…</option>
                  {heads.map((h) => <option key={h.code} value={h.code}>{h.label}</option>)}
                </select>
              </label>
              <fieldset className={label}><legend>Budget</legend>
                <div className="q-switch mt-1.5 w-full">
                  {[["BUDGETED", "Budgeted"], ["UNBUDGETED", "Unbudgeted"]].map(([v, text]) => <button key={v} type="button" aria-pressed={form.budget === v} className="flex-1 justify-center !h-9" onClick={() => set("budget", v)}>{text}</button>)}
                </div>
              </fieldset>
              <label className={label}>Department or project
                <input className="input-base mt-1.5" required value={form.department} onChange={(e) => set("department", e.target.value)} />
              </label>
              {!userTeam && (
                <label className={label}>Team
                  <select className="input-base mt-1.5" required value={form.teamName} onChange={(e) => set("teamName", e.target.value)}>
                    <option value="">Choose…</option>
                    {TEAM_NAMES.map((t) => <option key={t} value={t}>{words(t)}</option>)}
                  </select>
                </label>
              )}
              <label className={label}>Need by
                <input type="date" className="input-base mt-1.5" required value={form.needByDate} onChange={(e) => set("needByDate", e.target.value)} />
              </label>
              <fieldset className={label}><legend>Priority</legend>
                <div className="q-switch mt-1.5 w-full">
                  {PRIORITIES.map((p) => <button key={p} type="button" aria-pressed={form.priority === p} className="flex-1 justify-center !h-9 !px-1" onClick={() => set("priority", p)}>{words(p)}</button>)}
                </div>
              </fieldset>
              <label className={`${label} sm:col-span-2`}>Why is it needed?
                <textarea className="input-base mt-1.5 min-h-[80px]" value={form.description} onChange={(e) => set("description", e.target.value)} />
              </label>
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            {section(2, "Items", "Add each item and its price.")}
            <div className="mb-4 flex items-center gap-3"><span className="text-[13px] font-medium text-[#2B2F3A]">Currency</span>
              <div className="q-switch" role="group" aria-label="Currency">{currencies.map((c) => <button key={c} type="button" aria-pressed={form.currency === c} className="!px-4" onClick={() => set("currency", c)}>{c}</button>)}</div>
            </div>
            <div className="space-y-3">
              {form.items.map((item, i) => (
                <div key={i} className="grid grid-cols-2 gap-3 rounded-lg border border-[#DCDFE6] bg-[#F7F8FA] p-4 sm:grid-cols-12">
                  <label className={`${label} col-span-2 sm:col-span-5`}>Item name<input required className="input-base mt-1.5" value={item.name} onChange={(e) => setItem(i, { name: e.target.value })} /></label>
                  <label className={`${label} sm:col-span-2`}>Quantity<input type="number" min="1" step="1" required className="input-base mt-1.5" value={item.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} /></label>
                  <label className={`${label} sm:col-span-2`}>Unit price<input type="number" min="0.01" step="0.01" required className="input-base mt-1.5" value={item.price} onChange={(e) => setItem(i, { price: e.target.value })} /></label>
                  <label className={`${label} col-span-2 sm:col-span-3`}>Supplier<input className="input-base mt-1.5" value={item.supplier} onChange={(e) => setItem(i, { supplier: e.target.value })} /></label>
                  <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 text-[13px] sm:col-span-12">
                    <label className="flex items-center gap-2"><input type="checkbox" className="accent-[#F76641]" checked={item.isCharge} onChange={(e) => setItem(i, { isCharge: e.target.checked })} />This line is a charge (duty, freight or similar)</label>
                    <span className="flex items-center gap-4"><span className="font-semibold tabular-nums">{money((Number(item.price) || 0) * (Number(item.quantity) || 0), form.currency)}</span>
                      {form.items.length > 1 && <button type="button" className="font-medium text-[#B42318]" aria-label={`Remove item ${i + 1}`} onClick={() => set("items", form.items.filter((_, x) => x !== i))}>Remove</button>}</span>
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className="btn-secondary mt-4" onClick={() => set("items", [...form.items, emptyItem()])}><Icon name="plus" size={14} />Add item</button>
          </section>

          <section className="card p-5 sm:p-6">
            {section(3, "Files", "Quotes, specifications and anything the approvers should read.")}
            <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" className="accent-[#F76641]" checked={form.legalDocuments} onChange={(e) => set("legalDocuments", e.target.checked)} />Has documents for Legal to approve</label>
            <label className="mt-4 block rounded-lg border border-dashed border-[#C3C8D2] bg-[#F7F8FA] p-4 text-[13px] font-medium text-[#2B2F3A]">Quotes and documents
              <input type="file" multiple className="mt-2 block w-full text-[13px] font-normal" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
            </label>
          </section>
        </div>

        <aside className="card space-y-4 p-5 lg:sticky lg:top-[76px]">
          <h2>Summary</h2>
          <div><p className="text-xs text-[#566074]">Total</p><p className="q-figure text-[30px]">{money(total, form.currency)}</p><p className="text-[12.5px] text-[#566074]">{form.items.length} item{form.items.length > 1 ? "s" : ""}{form.currency !== "INR" && route ? ` · ${money(route.totalInr)} for approval` : ""}</p></div>
          <div className="border-t border-[#DCDFE6] pt-4">
            <h3 className="mb-2.5 !font-sans !text-[13px] !font-semibold !tracking-normal">Who will approve</h3>
            {!route ? <p className="text-[13px] text-[#566074]">Choose an expense head and price your items to see the approvers.</p> : (
              <ol className="space-y-2.5">
                {route.steps.map((s) => (
                  <li key={s.key} className="flex gap-2.5 text-[13px]"><span aria-hidden="true" className={`mt-[5px] h-2 w-2 shrink-0 rounded-full ${dot[s.status] ?? "bg-[#F76641]"}`} />
                    <span><span className="font-medium">{s.label}{s.group ? " (together)" : ""}</span><span className="block text-[12.5px] text-[#566074]">{s.status === "SKIPPED_REQUESTER" ? "Skipped, you are the recommender" : s.status === "COVERED" ? "Covered by an earlier approval" : s.person ?? "No holder set"}</span></span></li>
                ))}
              </ol>
            )}
          </div>
          {error && <p role="alert" className="text-[13px] text-[#B42318]">{error}</p>}
          <div className="space-y-2.5">
            <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? "Working…" : "Submit for approval"}</button>
            <button type="button" className="btn-secondary w-full" disabled={busy} onClick={saveDraft}>Save draft</button>
          </div>
        </aside>
      </div>
    </form>
  );
}
