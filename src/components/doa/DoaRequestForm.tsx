"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/base-path";
import { PRIORITIES, TEAM_NAMES } from "@/types/db";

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

  async function preview() {
    setError("");
    setBusy(true);
    const { ok, data } = await post("/api/doa/preview");
    setBusy(false);
    if (ok) setRoute(data);
    else setError(data.error ?? "Could not work out the approvers.");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    // save first and upload, so approvers never see a request before its quotes and documents
    let { ok, data } = await post("/api/doa/requests", { saveOnly: true });
    if (ok) {
      setForm((f) => ({ ...f, ticketId: data.id }));
      if (files.length > 0) {
        const upload = new FormData();
        files.forEach((f) => upload.append("files", f));
        const res = await apiFetch(`/api/requests/${data.id}/attachments`, { method: "POST", body: upload });
        if (!res.ok) {
          setBusy(false);
          setError((await res.json().catch(() => ({}))).error ?? "The files could not be uploaded, so the request was not submitted.");
          return;
        }
        setFiles([]);
      }
      ({ ok, data } = await post("/api/doa/requests", { ticketId: data.id }));
    }
    setBusy(false);
    if (ok) {
      router.push(`/requests/${data.id}`);
      router.refresh();
      return;
    }
    if (data.id) setForm((f) => ({ ...f, ticketId: data.id }));
    setError(data.error ?? "The request could not be submitted.");
  }

  const label = "block text-sm font-medium text-slate-700 dark:text-slate-200";
  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-xl font-semibold">{initial.ticketId ? "Correct and resubmit" : "New purchase request"}</h1>
      {returnNote && <p className="card border-l-4 border-l-orange-500 p-4 text-sm">Sent back with: {returnNote}</p>}

      <section className="card grid gap-4 p-4 sm:grid-cols-2">
        <label className={`${label} sm:col-span-2`}>Title
          <input className="input-base mt-1" required value={form.title} onChange={(e) => set("title", e.target.value)} />
        </label>
        <label className={label}>Expense head
          <select className="input-base mt-1" required value={form.expenseHead} onChange={(e) => set("expenseHead", e.target.value)}>
            <option value="">Choose…</option>
            {heads.map((h) => <option key={h.code} value={h.code}>{h.label}</option>)}
          </select>
        </label>
        <label className={label}>Budget
          <select className="input-base mt-1" value={form.budget} onChange={(e) => set("budget", e.target.value)}>
            <option value="BUDGETED">Budgeted</option>
            <option value="UNBUDGETED">Unbudgeted</option>
          </select>
        </label>
        <label className={label}>Department or project
          <input className="input-base mt-1" required value={form.department} onChange={(e) => set("department", e.target.value)} />
        </label>
        {!userTeam && (
          <label className={label}>Team
            <select className="input-base mt-1" required value={form.teamName} onChange={(e) => set("teamName", e.target.value)}>
              <option value="">Choose…</option>
              {TEAM_NAMES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
            </select>
          </label>
        )}
        <label className={label}>Need by
          <input type="date" className="input-base mt-1" required value={form.needByDate} onChange={(e) => set("needByDate", e.target.value)} />
        </label>
        <label className={label}>Priority
          <select className="input-base mt-1" value={form.priority} onChange={(e) => set("priority", e.target.value)}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p.charAt(0) + p.slice(1).toLowerCase()}</option>)}
          </select>
        </label>
        <label className={`${label} sm:col-span-2`}>Why is it needed?
          <textarea className="input-base mt-1 min-h-[80px]" value={form.description} onChange={(e) => set("description", e.target.value)} />
        </label>
      </section>

      <section className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Items</h2>
          <label className="flex items-center gap-2 text-sm">Currency
            <select className="input-base !w-auto" value={form.currency} onChange={(e) => set("currency", e.target.value)}>
              {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        </div>
        {form.items.map((item, i) => (
          <div key={i} className="grid gap-2 border-b border-slate-200 pb-3 dark:border-slate-700 sm:grid-cols-12">
            <label className="text-xs text-slate-500 sm:col-span-5">Item name<input required className="input-base mt-1" value={item.name} onChange={(e) => setItem(i, { name: e.target.value })} /></label>
            <label className="text-xs text-slate-500 sm:col-span-2">Quantity<input type="number" min="1" step="1" required className="input-base mt-1" value={item.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} /></label>
            <label className="text-xs text-slate-500 sm:col-span-2">Unit price<input type="number" min="0.01" step="0.01" required className="input-base mt-1" value={item.price} onChange={(e) => setItem(i, { price: e.target.value })} /></label>
            <label className="text-xs text-slate-500 sm:col-span-3">Supplier<input className="input-base mt-1" value={item.supplier} onChange={(e) => setItem(i, { supplier: e.target.value })} /></label>
            <label className="flex items-center gap-2 text-xs sm:col-span-9">
              <input type="checkbox" checked={item.isCharge} onChange={(e) => setItem(i, { isCharge: e.target.checked })} />
              This line is a charge (duty, freight or similar)
            </label>
            {form.items.length > 1 && (
              <button type="button" className="text-xs text-red-600 sm:col-span-3 sm:text-right" aria-label={`Remove item ${i + 1}`} onClick={() => set("items", form.items.filter((_, x) => x !== i))}>Remove</button>
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="btn-secondary" onClick={() => set("items", [...form.items, emptyItem()])}>Add item</button>
          <p className="text-sm font-semibold">Total: {form.currency} {total.toLocaleString("en-IN")}</p>
        </div>
      </section>

      <section className="card space-y-3 p-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.legalDocuments} onChange={(e) => set("legalDocuments", e.target.checked)} />
          Has documents for Legal to approve
        </label>
        <label className={label}>Quotes and documents
          <input type="file" multiple className="mt-1 block text-sm" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        </label>
      </section>

      {route && (
        <section className="card p-4">
          <h2 className="font-semibold">Who will approve · ₹{Math.round(route.totalInr).toLocaleString("en-IN")}</h2>
          <ol className="mt-2 space-y-1 text-sm">
            {route.steps.map((s) => (
              <li key={s.key} className="flex justify-between gap-3">
                <span>{s.label}{s.group ? " (together)" : ""}</span>
                <span className="text-slate-500">
                  {s.status === "SKIPPED_REQUESTER" ? "Skipped, you are the recommender" : s.status === "COVERED" ? "Covered by an earlier approval" : s.person ?? "No holder set"}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-3">
        <button type="button" className="btn-secondary" disabled={busy} onClick={preview}>Show approvers</button>
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Working…" : "Submit for approval"}</button>
      </div>
    </form>
  );
}
