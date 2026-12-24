/** Shown while a corrected request is being approved again, from the note saved when it was resubmitted. */
export function Changes({ status, activity }: { status: string; activity: { action: string; remarks: string | null }[] }) {
  const note = activity.find((a) => a.action === "resubmitted")?.remarks;
  if (status !== "PENDING_DOA_APPROVAL" || !note) return null;
  return (
    <section className="rounded-lg border border-[#F4D9A6] bg-[#FFF8E8] px-4 py-3.5">
      <h2 className="mb-1">What changed since it was sent back</h2>
      <p className="whitespace-pre-line break-words text-[13.5px] text-[#2B2F3A]">{note}</p>
    </section>
  );
}
