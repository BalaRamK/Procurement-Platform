import { withBase } from "@/lib/base-path";

/** Frame shared by the sign-in and sign-out pages: the brand on one side, the action on the other. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main id="main-content" className="flex min-h-[calc(100dvh-var(--q-top)+56px)] items-center justify-center px-4 py-8">
      <div className="card grid w-full max-w-[880px] overflow-hidden md:grid-cols-[1fr_1fr]">
        <div className="q-dark flex flex-col justify-between gap-6 bg-[#050404] px-6 py-6 text-white sm:px-8 md:min-h-[480px] md:py-10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={withBase("/brand/qnu-full-on-dark.png")} alt="QNu, Proactively Quantum" width={546} height={258} className="h-auto w-[132px] md:w-[200px]" />
          <div>
            <p className="font-mono text-[11px] tracking-[.18em] text-[#F76641]">PROCUREMENT</p>
            <p className="q-figure mt-2 text-[20px] leading-snug !text-white md:text-[26px]">From request to delivery, in one place.</p>
            <ol className="mt-5 hidden flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[#C9CED8] md:flex">
              {["Request", "Approve", "Order", "Receive"].map((step, i) => (
                <li key={step} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden="true" className="text-[#F76641]">&rarr;</span>}
                  {step}
                </li>
              ))}
            </ol>
          </div>
        </div>
        <div className="flex flex-col justify-center p-6 sm:p-8 md:p-10">{children}</div>
      </div>
    </main>
  );
}
