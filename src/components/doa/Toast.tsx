"use client";

import { useEffect, useState } from "react";

/** A short confirmation that outlives the screen part that caused it, such as a request leaving the inbox. */
export function toast(message: string) {
  window.dispatchEvent(new CustomEvent("toast", { detail: message }));
}

export function Toast() {
  const [message, setMessage] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (e: Event) => {
      clearTimeout(timer);
      setMessage((e as CustomEvent<string>).detail);
      timer = setTimeout(() => setMessage(""), 6000);
    };
    window.addEventListener("toast", show);
    return () => {
      window.removeEventListener("toast", show);
      clearTimeout(timer);
    };
  }, []);
  // the region is always there, so a screen reader hears what is put into it
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[calc(var(--q-top)+8px)] z-50 flex justify-center px-4 print:hidden">
      {message && <p className="q-glass-dark max-w-lg rounded-lg bg-[#050404] px-4 py-3 text-[13.5px] text-white shadow-lg">{message}</p>}
    </div>
  );
}
