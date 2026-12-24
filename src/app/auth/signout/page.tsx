"use client";

import Link from "next/link";
import { useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { AuthShell } from "@/components/auth/AuthShell";
import { withBase } from "@/lib/base-path";

export default function SignOutPage() {
  const { data: session, status } = useSession();
  const [busy, setBusy] = useState(false);
  const who = session?.user?.email;

  if (status === "unauthenticated") {
    return (
      <AuthShell>
        <h1>You are signed out</h1>
        <p className="mt-1.5 text-[#566074]">Sign in again to see your requests.</p>
        <Link href="/auth/signin" className="btn-primary mt-6 w-full !min-h-[44px]">Go to sign in</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <h1>Sign out?</h1>
      <p className="mt-1.5 break-words text-[#566074]">{who ? <>You are signed in as <strong className="text-[#050404]">{who}</strong>.</> : "Checking who is signed in\u2026"}</p>
      <button
        type="button"
        disabled={busy || status === "loading"}
        onClick={() => {
          setBusy(true);
          void signOut({ callbackUrl: withBase("/auth/signin?signedOut=1") });
        }}
        className="btn-primary mt-6 w-full !min-h-[44px]"
      >
        {busy ? "Signing out\u2026" : "Sign out"}
      </button>
      <Link href="/inbox" className="btn-secondary mt-3 w-full !min-h-[44px]">Stay signed in</Link>
      <p className="mt-6 text-[13px] text-[#566074]">This does not sign you out of your Microsoft account.</p>
    </AuthShell>
  );
}
