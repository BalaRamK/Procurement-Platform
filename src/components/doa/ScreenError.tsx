"use client";

/** A screen that could not load says so and offers another go. Only the new version draws it. */
export function ScreenError({ error, reset }: { error: Error; reset: () => void }) {
  if (process.env.NEXT_PUBLIC_DOA_ENABLED !== "true") throw error;
  return (
    <div role="alert" className="card mx-auto my-8 max-w-md space-y-3 p-6 text-center">
      <h2>This did not load</h2>
      <p className="text-[13.5px] text-[#566074]">Nothing you did was lost. Check your connection and try again.</p>
      <button type="button" className="btn-primary" onClick={reset}>Try again</button>
    </div>
  );
}
