/** What the requester changed between a request being sent back and being submitted again. */

export type SnapshotItem = { name: string; quantity: number; price: number | null; supplier: string | null; description: string | null; partNumber: string | null };

export type Snapshot = {
  title: string; reason: string | null; department: string | null; needBy: string | null; priority: string | null; deliverTo: string | null;
  currency: string; expenseHead: string | null; budget: string | null; legal: boolean; items: SnapshotItem[]; files: string[];
};

const words = (v: string | null) => (v ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, " ") : null);
const money = (n: number | null, currency: string) => (n == null ? null : `${currency === "INR" ? "₹" : `${currency} `}${n.toLocaleString("en-IN")}`);
const shown = (v: string | null) => (v?.trim() ? v.trim() : "nothing");
const same = (a: string | null, b: string | null) => (a ?? "").trim() === (b ?? "").trim();

export function describeChanges(before: Snapshot, after: Snapshot): string[] {
  const out: string[] = [];
  const field = (label: string, a: string | null, b: string | null) => {
    if (!same(a, b)) out.push(`${label}: ${shown(a)} → ${shown(b)}`);
  };
  field("Title", before.title, after.title);
  field("Expense head", before.expenseHead, after.expenseHead);
  field("Budget", words(before.budget), words(after.budget));
  field("Legal documents", before.legal ? "Yes" : "No", after.legal ? "Yes" : "No");
  field("Department or project", before.department, after.department);
  field("Need by", before.needBy, after.needBy);
  field("Priority", words(before.priority), words(after.priority));
  field("Deliver to", before.deliverTo, after.deliverTo);
  field("Currency", before.currency, after.currency);
  if (!same(before.reason, after.reason)) out.push("Why it is needed: rewritten");

  // items are matched by name first, so inserting a row does not make every later row look changed
  const key = (i: SnapshotItem) => i.name.trim().toLowerCase();
  const left = after.items.slice();
  const pairs: [SnapshotItem, SnapshotItem | null][] = before.items.map((old) => {
    const at = left.findIndex((i) => key(i) === key(old));
    return [old, at < 0 ? null : left.splice(at, 1)[0]];
  });
  // what is left over on both sides in order is a renamed item
  for (const pair of pairs) if (!pair[1] && left.length > 0) pair[1] = left.shift()!;
  for (const [a, b] of pairs) {
    if (!b) {
      out.push(`Item removed: ${a.name}`);
      continue;
    }
    field(`${a.name}, name`, a.name, b.name);
    field(`${a.name}, quantity`, String(a.quantity), String(b.quantity));
    field(`${a.name}, unit price`, money(a.price, before.currency), money(b.price, after.currency));
    field(`${a.name}, supplier`, a.supplier, b.supplier);
    field(`${a.name}, description`, a.description, b.description);
    field(`${a.name}, part number`, a.partNumber, b.partNumber);
  }
  for (const i of left) out.push(`Item added: ${i.name} (${i.quantity} × ${money(i.price, after.currency) ?? "no price"})`);

  for (const f of after.files.filter((f) => before.files.indexOf(f) < 0)) out.push(`File added: ${f}`);
  for (const f of before.files.filter((f) => after.files.indexOf(f) < 0)) out.push(`File removed: ${f}`);
  return out;
}
