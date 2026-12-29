/** Grey bars while a screen is on its way. */
export function Loading() {
  return (
    <div role="status" className="animate-pulse space-y-3 p-4 motion-reduce:animate-none sm:p-6">
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="h-7 w-48 rounded bg-[#DCDFE6]" />
      {[0, 1, 2, 3, 4].map((i) => <div aria-hidden="true" key={i} className="q-card h-16 rounded-lg bg-white" />)}
    </div>
  );
}
