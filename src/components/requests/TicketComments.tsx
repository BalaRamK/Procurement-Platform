"use client";
import { apiFetch } from "@/lib/base-path";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Avatar, dateTime } from "@/components/doa/ui";

type Comment = {
  id: string;
  body: string;
  createdAt: string;
  user: { email: string | null; name: string | null };
};

type MentionUser = { id: string; name: string | null; email: string };

function formatCommentBody(body: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const re = /@\[([^\]]*)\]\(([a-f0-9-]{36})\)/gi;
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    if (m.index > lastIndex) {
      parts.push(body.slice(lastIndex, m.index));
    }
    parts.push(
      <span key={m.index} className="font-medium text-primary-600 dark:text-primary-400">
        @{m[1] || "user"}
      </span>
    );
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex < body.length) parts.push(body.slice(lastIndex));
  return parts.length === 1 && typeof parts[0] === "string" ? parts[0] : <>{parts}</>;
}

/** A logged step (approved, sent back, ordered) shown in the same list as the comments in the new design. */
export type ActivityEvent = { id: string; who: string; text: string; remarks: string | null; at: string };

export function TicketComments({ ticketId, events, readOnly = false }: { ticketId: string; events?: ActivityEvent[]; readOnly?: boolean }) {
  const router = useRouter();
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState("");
  const [mentionUsers, setMentionUsers] = useState<MentionUser[]>([]);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionStart, setMentionStart] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentions, setMentions] = useState<{ displayName: string; userId: string }[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    apiFetch("/api/requests/" + ticketId + "/comments")
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setComments(Array.isArray(data) ? data : []))
      .finally(() => setLoading(false));
  }, [ticketId]);

  useEffect(() => {
    apiFetch("/api/requests/" + ticketId + "/mention-users")
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setMentionUsers(Array.isArray(data) ? data : []))
      .catch(() => setMentionUsers([]));
  }, [ticketId]);

  const filteredMentionUsers = mentionQuery.trim()
    ? mentionUsers.filter((u) => {
        const q = mentionQuery.toLowerCase();
        const name = (u.name ?? "").toLowerCase();
        const email = (u.email ?? "").toLowerCase();
        return name.includes(q) || email.includes(q);
      })
    : mentionUsers;
  const selectedUser = filteredMentionUsers[mentionIndex] ?? null;

  const insertMention = useCallback((user: MentionUser) => {
    const displayName = user.name || user.email || "user";
    const insert = `@${displayName} `;
    const start = mentionStart;
    const queryLen = mentionQuery.length + 1;
    setBody((prev) => prev.slice(0, start) + insert + prev.slice(start + queryLen));
    setMentions((prev) => [...prev, { displayName, userId: user.id }]);
    setMentionOpen(false);
    setMentionQuery("");
    setMentionIndex(0);
    setTimeout(() => textareaRef.current?.focus(), 0);
  }, [mentionStart, mentionQuery]);

  function handleBodyChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const v = e.target.value;
    const pos = e.target.selectionStart ?? v.length;
    setBody(v);

    const beforeCursor = v.slice(0, pos);
    const atIdx = beforeCursor.lastIndexOf("@");
    if (atIdx !== -1) {
      const afterAt = beforeCursor.slice(atIdx + 1);
      if (!/\s/.test(afterAt) && !afterAt.includes("](")) {
        setMentionQuery(afterAt);
        setMentionStart(atIdx);
        setMentionOpen(true);
        setMentionIndex(0);
        return;
      }
    }
    setMentionOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!mentionOpen) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setMentionIndex((i) => Math.min(i + 1, filteredMentionUsers.length - 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setMentionIndex((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === "Enter" && selectedUser) {
      e.preventDefault();
      insertMention(selectedUser);
      return;
    }
    if (e.key === "Escape") {
      setMentionOpen(false);
    }
  }

  function buildBodyWithMentionIds(): string {
    let out = body.trim();
    for (const m of mentions) {
      const needle = "@" + m.displayName;
      const idx = out.indexOf(needle);
      if (idx !== -1) {
        out = out.slice(0, idx) + `@[${m.displayName}](${m.userId})` + out.slice(idx + needle.length);
      }
    }
    return out;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setSubmitting(true);
    setFailed("");
    try {
      const bodyToSend = buildBodyWithMentionIds();
      const res = await apiFetch("/api/requests/" + ticketId + "/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: bodyToSend }),
      });
      if (!res.ok) throw new Error("Failed");
      const comment = await res.json();
      setComments((prev) => [...prev, comment]);
      setBody("");
      setMentions([]);
      setMentionOpen(false);
      router.refresh();
    } catch {
      // what was typed stays in the box
      setFailed("Your comment was not posted. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const mentionList = mentionOpen && filteredMentionUsers.length > 0 && (
    <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-48 overflow-y-auto rounded-md border border-[#DCDFE6] bg-white shadow-lg">
      {filteredMentionUsers.map((u, i) => (
        <button key={u.id} type="button" onClick={() => insertMention(u)} className={`block w-full px-3 py-2 text-left text-[13.5px] ${i === mentionIndex ? "bg-[#FFEDE6]" : "hover:bg-[#F7F8FA]"}`}>{u.name || u.email}</button>
      ))}
    </div>
  );

  if (events) {
    const feed = [
      ...events.map((e) => ({ id: e.id, who: e.who, text: e.text as string | null, body: e.remarks as React.ReactNode, at: e.at })),
      ...comments.map((c) => ({ id: c.id, who: c.user.name ?? c.user.email ?? "Someone", text: null, body: formatCommentBody(c.body), at: c.createdAt })),
    ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    return (
      <section className="card p-5">
        <h2 className="mb-1">History and questions</h2>
        <p className="mb-3 text-[13px] text-[#566074]">{readOnly ? "Read only." : "Ask or comment. Whoever it is waiting on, or the requester, is told."}</p>
        {!readOnly && <form onSubmit={handleSubmit} className="flex items-start gap-2">
          <div className="relative min-w-0 flex-1">
            <textarea ref={textareaRef} rows={1} value={body} onChange={handleBodyChange} onKeyDown={handleKeyDown} aria-label="Comment" placeholder="Comment, @ to mention" className="input-base block h-10 resize-y" />
            {mentionList}
          </div>
          <button type="submit" disabled={submitting || !body.trim()} className="btn-secondary">{submitting ? "Posting…" : "Post"}</button>
        </form>}
        {failed && <p role="alert" className="mt-2 text-[13px] text-[#B42318]">{failed}</p>}
        <ul className="mt-4 space-y-3.5">
          {loading && <li className="text-[13.5px] text-[#566074]">Loading comments…</li>}
          {!loading && feed.length === 0 && <li className="text-[13.5px] text-[#566074]">Nothing yet.</li>}
          {feed.map((f) => (
            <li key={f.id} className="flex gap-2.5 text-[13.5px]">
              <Avatar name={f.who} size={26} />
              <div className="min-w-0">
                <p><span className="font-medium">{f.who}</span>{f.text ? ` ${f.text}` : ""} <span className="text-[#566074]">· {dateTime(f.at)}</span></p>
                {f.body && <p className="whitespace-pre-line break-words text-[#2B2F3A]">{f.body}</p>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="card-header border-b px-6 py-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Internal comments</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Approvals and clarifications. Type <kbd className="rounded border border-slate-300 bg-slate-100 px-1 py-0.5 text-xs dark:border-slate-600 dark:bg-slate-800">@</kbd> to mention someone and notify them.
        </p>
      </div>
      <div className="divide-y divide-white/20 dark:divide-white/10">
        {loading ? (
          <div className="px-6 py-8 text-center text-slate-500 dark:text-slate-400">Loading…</div>
        ) : comments.length === 0 ? (
          <div className="px-6 py-8 text-center text-slate-500 dark:text-slate-400">No comments yet.</div>
        ) : (
          comments.map((c) => (
            <div key={c.id} className="px-6 py-4">
              <p className="text-sm text-slate-900 dark:text-slate-100">{formatCommentBody(c.body)}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {c.user.name ?? c.user.email ?? "—"} · {new Date(c.createdAt).toLocaleString()}
              </p>
            </div>
          ))
        )}
      </div>
      {failed && <p role="alert" className="px-6 pt-3 text-sm text-red-600">{failed}</p>}
      {!readOnly && <form onSubmit={handleSubmit} className="card-header border-t border-white/25 px-6 py-4 dark:border-white/10">
        <div className="relative">
          <textarea
            ref={textareaRef}
            value={body}
            onChange={handleBodyChange}
            onKeyDown={handleKeyDown}
            className="input-base min-h-[80px]"
            placeholder="Add a comment… Type @ to mention someone"
            rows={2}
            spellCheck={false}
          />
          {mentionOpen && filteredMentionUsers.length > 0 && (
            <div className="absolute bottom-full left-0 right-0 z-20 mb-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-600 dark:bg-slate-800">
              {filteredMentionUsers.map((u, i) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => insertMention(u)}
                  className={`block w-full px-4 py-2.5 text-left text-sm transition ${
                    i === mentionIndex
                      ? "bg-primary-100 text-primary-900 dark:bg-primary-900/40 dark:text-primary-100"
                      : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700/50"
                  }`}
                >
                  <span className="font-medium">{u.name || u.email}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="submit" disabled={submitting || !body.trim()} className="btn-primary mt-3">
          {submitting ? "Sending…" : "Add comment"}
        </button>
      </form>}
    </div>
  );
}
