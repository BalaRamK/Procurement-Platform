"use client";

import { useEffect } from "react";

const TARGETS = ".btn-primary, .btn-secondary, .btn-danger, .btn-success, .q-filter, .q-switch > *, header.q-bar a, header.q-bar button, nav.q-glass > a, nav[aria-label='Admin'] > a, a.card, a.q-card";

/** Tells the glass styles where the pointer is on a button, and where it was pressed. The effects themselves are in doa-theme.css. */
export function GlassLight() {
  useEffect(() => {
    const at = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(TARGETS);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      el.style.setProperty("--q-x", `${e.clientX - box.left}px`);
      el.style.setProperty("--q-y", `${e.clientY - box.top}px`);
      return el;
    };
    const press = (e: PointerEvent) => {
      const el = at(e);
      if (!el) return;
      // taken off and put back so a second click ripples again
      el.removeAttribute("data-pressed");
      void el.offsetWidth;
      el.setAttribute("data-pressed", "");
    };
    const done = (e: AnimationEvent) => {
      if (e.animationName === "q-ripple") (e.target as Element).removeAttribute("data-pressed");
    };
    document.addEventListener("pointermove", at, { passive: true });
    document.addEventListener("pointerdown", press, { passive: true });
    document.addEventListener("animationend", done);
    return () => {
      document.removeEventListener("pointermove", at);
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("animationend", done);
    };
  }, []);
  return null;
}
