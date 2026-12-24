"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, withBase } from "@/lib/base-path";
import { Icon, shortDate } from "./ui";

export type ShownFile = { id: string; name: string; uploader: string | null; at: string; preview: boolean };

/** The request's files, who added each and when, with a quick look for PDFs and pictures. */
export function Files({ ticketId, files, canAdd, canDelete }: { ticketId: string; files: ShownFile[]; canAdd: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function change(work: () => Promise<Response>) {
    setBusy(true);
    setError("");
    try {
      const res = await work();
      if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "That did not work.");
      else router.refresh();
    } catch {
      setError("No connection. Check your network and try again.");
    }
    setBusy(false);
  }

  function add(list: FileList | null) {
    if (!list?.length) return;
    const form = new FormData();
    Array.from(list).forEach((f) => form.append("files", f));
    void change(() => apiFetch(`/api/requests/${ticketId}/attachments`, { method: "POST", body: form }));
  }

  const url = (id: string) => withBase(`/api/requests/${ticketId}/attachments/${id}`);
  return (
    <section className="card p-5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2>Files</h2>
        {canAdd && (
          <label className="btn-secondary cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-[#B8360F]">
            {busy ? "Working…" : "Add a file"}
            <input type="file" multiple className="sr-only" disabled={busy} onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
      {error && <p role="alert" className="mb-2 text-[13px] text-[#B42318]">{error}</p>}
      {files.length === 0 ? <p className="text-[13.5px] text-[#566074]">No files.</p> : (
        <ul>
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#DCDFE6] py-2.5 text-[13.5px] first:border-t-0">
              <span className="flex min-w-0 flex-1 items-center gap-2"><Icon name="file" size={14} /><span className="min-w-0"><span className="block truncate font-medium">{f.name}</span><span className="block text-[12.5px] text-[#566074]">{[f.uploader, shortDate(f.at)].filter(Boolean).join(" · ")}</span></span></span>
              {f.preview && <a className="q-link" href={`${url(f.id)}?preview=1`} target="_blank" rel="noopener">Preview</a>}
              <a className="q-link" href={url(f.id)}>Download</a>
              {canDelete && <button type="button" className="font-medium text-[#B42318]" disabled={busy} aria-label={`Remove ${f.name}`} onClick={() => { if (window.confirm(`Remove ${f.name}?`)) void change(() => apiFetch(`/api/requests/${ticketId}/attachments/${f.id}`, { method: "DELETE" })); }}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
