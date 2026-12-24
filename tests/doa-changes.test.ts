import assert from "node:assert/strict";
import test from "node:test";
import { describeChanges, type Snapshot } from "../src/lib/doa/changes";

const item = (name: string, price: number, quantity = 1) => ({ name, quantity, price, supplier: null, description: null, partNumber: null });
const base: Snapshot = {
  title: "Laser", reason: "For the lab", department: "Lab", needBy: "2027-01-29", priority: "MEDIUM", deliverTo: null, currency: "INR",
  expenseHead: "General Admin", budget: "BUDGETED", legal: false, items: [item("Laser", 1000), item("Lens", 50)], files: ["quote.pdf"],
};

test("an untouched request has no changes", () => {
  assert.deepEqual(describeChanges(base, { ...base, items: base.items.slice() }), []);
});

test("lists changed fields, prices, items and files", () => {
  const out = describeChanges(base, { ...base, budget: "UNBUDGETED", items: [item("Mount", 10), item("Laser", 2000)], files: ["quote2.pdf"] });
  assert.ok(out.includes("Budget: Budgeted → Unbudgeted"));
  assert.ok(out.includes("Laser, unit price: ₹1,000 → ₹2,000"));
  assert.ok(out.includes("Lens, name: Lens → Mount"));
  assert.ok(out.includes("File added: quote2.pdf"));
  assert.ok(out.includes("File removed: quote.pdf"));
});

test("reports added and removed items", () => {
  assert.deepEqual(describeChanges(base, { ...base, items: [base.items[0]] }), ["Item removed: Lens"]);
  assert.deepEqual(describeChanges(base, { ...base, items: [...base.items, item("Cable", 5, 2)] }), ["Item added: Cable (2 × ₹5)"]);
});
