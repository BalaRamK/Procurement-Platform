"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Keyboard shortcuts for the inbox: J and K move, A goes to the Approve button, C and R open the box that sending back or
 * rejecting needs. No single key approves or rejects by itself, because a stray key press must not spend money.
 */
export function InboxKeys({ prev, next }: { prev: string | null; next: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      const key = e.key.toLowerCase();
      if (key === "j" && next) router.push(next, { scroll: false });
      else if (key === "k" && prev) router.push(prev, { scroll: false });
      else if (key === "a") document.querySelector<HTMLElement>("[data-approve]")?.focus();
      else if (key === "c" || key === "r") {
        const button = document.querySelector<HTMLElement>(key === "c" ? "[data-sendback]" : "[data-reject]");
        if (button) {
          e.preventDefault();
          button.click();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [prev, next, router]);
  return null;
}
