"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/base-path";

/**
 * One way to send an action: the button is busy while it goes, a failure says why in words, and a lost connection
 * never leaves it stuck on "Working".
 */
export function useSend() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send<T = Record<string, unknown>>(path: string, body: unknown, method = "POST"): Promise<T | null> {
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError((data as { error?: string }).error ?? "That did not work. Please try again.");
        return null;
      }
      window.dispatchEvent(new Event("inbox-changed"));
      router.refresh();
      return data as T;
    } catch {
      setError("No connection. Check your network and try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { send, busy, error, setError };
}
