"use client";

import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { AuthShell } from "@/components/auth/AuthShell";
import { ThemeToggle } from "@/components/ThemeToggle";
import { apiFetch, withBase } from "@/lib/base-path";

type Persona = { email: string; name: string; roles: string[]; team: string | null; positions: string[] };

const doa = process.env.NEXT_PUBLIC_DOA_ENABLED === "true";
const field = doa ? "input-base mt-1.5" : "mt-1 w-full rounded-xl border border-white/10 bg-[#0f0f12] px-3 py-2.5 text-sm text-white";

/** Test site only: sign in as a fake persona. Renders nothing unless the server offers a persona list (it does not on the live site). */
function TestSignIn() {
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(new URLSearchParams(window.location.search).get("error") === "CredentialsSignin");
    apiFetch("/api/test-login/personas")
      .then((res) => (res.ok ? res.json() : []))
      .then((list: Persona[]) => {
        setPersonas(list);
        if (list[0]) setEmail(list[0].email);
      })
      .catch(() => {});
  }, []);

  if (personas.length === 0) return null;

  const describe = (p: Persona) => {
    const what = p.positions.length > 0 ? p.positions.join(", ") : p.roles.map((r) => r.replace(/_/g, " ").toLowerCase()).join(", ");
    return `${p.name} (${what}${p.team ? `, ${p.team.toLowerCase()}` : ""})`;
  };

  return (
    <form
      className={doa ? "mt-6 border-t border-[#DCDFE6] pt-5" : "mt-8 border-t border-white/10 pt-6"}
      onSubmit={(e) => {
        e.preventDefault();
        void signIn("test-login", { email, password, callbackUrl: withBase(doa ? "/inbox" : "/dashboard") });
      }}
    >
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#F76641]" style={doa ? { color: "#B8360F" } : undefined}>Test site only</p>
      <label htmlFor="persona" className={doa ? "mt-3 block text-[13px] font-medium" : "mt-3 block text-sm text-slate-300"}>Sign in as</label>
      <select
        id="persona"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={field}
      >
        {personas.map((p) => (
          <option key={p.email} value={p.email}>{describe(p)}</option>
        ))}
      </select>
      <label htmlFor="test-password" className={doa ? "mt-3 block text-[13px] font-medium" : "mt-3 block text-sm text-slate-300"}>Test password</label>
      <input
        id="test-password"
        type="password"
        autoComplete="off"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={field}
      />
      {failed && (
        <p role="alert" className={doa ? "mt-3 text-sm text-[#B42318]" : "mt-3 text-sm text-red-300"}>
          Wrong password, or too many tries. Wait a few minutes and try again.
        </p>
      )}
      <button
        type="submit"
        disabled={!password}
        className={doa ? "btn-primary mt-4 w-full" : "mt-4 w-full rounded-xl border border-[#F76641] bg-[#F76641] py-2.5 text-sm font-medium text-[#050404] disabled:opacity-50"}
      >
        Test sign-in
      </button>
    </form>
  );
}

/** Where to land after sign-in: the page the user originally requested (e.g. an emailed request link), if it's a safe same-site path. */
function getCallbackUrl() {
  const home = withBase(doa ? "/inbox" : "/dashboard");
  try {
    const raw = new URLSearchParams(window.location.search).get("callbackUrl");
    if (!raw) return home;
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return home;
    const path = `${url.pathname}${url.search}`;
    return path.startsWith("/") && !path.startsWith("//") && !path.startsWith(withBase("/auth/")) ? path : home;
  } catch {
    return home;
  }
}

/** The new version's sign-in page. */
function DoaSignIn() {
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const error = query.get("error");
    // a wrong test password is explained next to the test form
    if (error === "AccessDenied") setNotice({ error: true, text: "This account does not have access. Contact IT." });
    else if (error && error !== "CredentialsSignin" && error !== "SessionRequired") setNotice({ error: true, text: "Sign-in did not finish. Try again, or contact IT if it keeps happening." });
    else if (sessionStorage.getItem("signed-out")) setNotice({ error: false, text: "You have signed out." });
    sessionStorage.removeItem("signed-out");
  }, []);

  return (
    <AuthShell>
      <h1>Sign in</h1>
      <p className="mt-1.5 text-[#566074]">Use your QNu work account.</p>
      {notice && (
        <p role={notice.error ? "alert" : "status"} className={`mt-4 rounded-md border px-3 py-2 text-sm ${notice.error ? "border-[#F4B4AE] bg-[#FEF3F2] text-[#B42318]" : "border-[#A9DCC0] bg-[#F0FAF4] text-[#175C36]"}`}>
          {notice.text}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void signIn("azure-ad", { callbackUrl: getCallbackUrl() });
        }}
        className="btn-secondary mt-6 w-full !min-h-[48px]"
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path fill="#F25022" d="M0 0h7.6v7.6H0z" /><path fill="#7FBA00" d="M8.4 0H16v7.6H8.4z" /><path fill="#00A4EF" d="M0 8.4h7.6V16H0z" /><path fill="#FFB900" d="M8.4 8.4H16V16H8.4z" /></svg>
        {busy ? "Opening Microsoft\u2026" : "Sign in with Microsoft"}
      </button>
      <TestSignIn />
      <p className="mt-6 text-[13px] text-[#566074]">No access yet? Contact IT.</p>
    </AuthShell>
  );
}

export default function SignInPage() {
  if (doa) return <DoaSignIn />;
  return (
    <div className="relative z-10 flex min-h-screen items-center justify-center bg-[#0f0f12] px-4 py-8 dark:bg-[#0f0f12]">
      {/* Theme toggle: top-right */}
      <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>
      {/* Main card: split panel, rounded, soft shadow */}
      <div className="flex w-full max-w-4xl overflow-hidden rounded-[1.5rem] bg-[#1a1a1f] shadow-2xl shadow-black/40 ring-1 ring-white/5">
        {/* Window controls (macOS style) */}
        <div className="absolute left-5 top-5 flex gap-2 z-10">
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
          <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
          <span className="h-3 w-3 rounded-full bg-[#28c840]" />
        </div>

        {/* Left panel: sign-in form */}
        <div className="relative flex flex-1 flex-col justify-center px-12 py-14 pl-14 pt-16 sm:px-16">
          <h1 className="text-3xl font-bold tracking-tight text-white">
            Sign in
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Use your company account to continue
          </p>
          <div className="mt-10">
            <button
              type="button"
              onClick={() => signIn("azure-ad", { callbackUrl: getCallbackUrl() })}
              className="flex w-full items-center justify-center gap-3 rounded-[1.25rem] py-3.5 text-base font-medium text-white transition-opacity hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:ring-offset-2 focus:ring-offset-[#1a1a1f]"
              style={{
                background: "linear-gradient(90deg, #3f3f46 0%, #52525b 50%, #71717a 100%)",
                boxShadow: "0 1px 0 0 rgba(255,255,255,0.08) inset, 0 4px 12px rgba(0,0,0,0.3)",
              }}
            >
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 21 21" fill="none" aria-hidden>
                <path
                  d="M10 0C4.477 0 0 4.477 0 10s4.477 10 10 10 10-4.477 10-10S15.523 0 10 0zm4.5 14.5h-3v-4h3v4zm0-5h-3V7h3v2.5zm-4 5h-3v-4h3v4zm0-5h-3V7h3v2.5zm-4 5H5v-4h2.5v4zm0-5H5V7h2.5v2.5z"
                  fill="currentColor"
                />
              </svg>
              Sign in with Microsoft
            </button>
          </div>
          <TestSignIn />
          <p className="mt-8 text-center text-sm text-slate-500">
            Single sign-on with Azure AD. Contact IT if you need access.
          </p>
        </div>

        {/* Right panel: celestial decorative */}
        <div className="relative hidden w-[48%] overflow-hidden rounded-r-[1.5rem] bg-[#0d0d10] sm:block">
          {/* Stars */}
          <div className="absolute inset-0 opacity-80">
            {[...Array(40)].map((_, i) => (
              <span
                key={i}
                className="absolute h-px w-px rounded-full bg-white"
                style={{
                  left: `${(i * 13 + 7) % 100}%`,
                  top: `${(i * 17 + 11) % 100}%`,
                  opacity: 0.3 + (i % 4) * 0.15,
                  width: i % 3 === 0 ? "2px" : "1px",
                  height: i % 3 === 0 ? "2px" : "1px",
                }}
              />
            ))}
          </div>
          {/* Light streaks */}
          <div
            className="absolute left-1/2 top-1/2 h-32 w-px -translate-x-1/2 -translate-y-1/2 opacity-30"
            style={{
              background: "linear-gradient(180deg, transparent 0%, rgba(147, 197, 253, 0.6) 20%, rgba(147, 197, 253, 0.3) 50%, transparent 100%)",
            }}
          />
          <div
            className="absolute right-[28%] top-[22%] h-24 w-px opacity-25"
            style={{
              background: "linear-gradient(180deg, transparent 0%, rgba(147, 197, 253, 0.5) 30%, transparent 100%)",
            }}
          />
          {/* Large orb (planet) with glow */}
          <div className="absolute left-1/2 top-1/2 h-32 w-32 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-b from-sky-200/90 to-sky-400/70 shadow-lg" style={{ boxShadow: "0 0 60px 20px rgba(147, 197, 253, 0.25), 0 0 100px 40px rgba(147, 197, 253, 0.1)" }} />
          <div className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-100/80" />
          {/* Smaller orb */}
          <div className="absolute right-[22%] top-[18%] h-14 w-14 rounded-full bg-sky-200/70" style={{ boxShadow: "0 0 30px 10px rgba(147, 197, 253, 0.2)" }} />
          {/* Brand at bottom */}
          <div className="absolute bottom-8 left-0 right-0 text-center">
            <span className="text-sm font-medium tracking-wide text-white/90">
              Procurement
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
