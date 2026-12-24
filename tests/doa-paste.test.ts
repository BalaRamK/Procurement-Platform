import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePastedItems } from "../src/lib/doa/paste";

test("rows from a spreadsheet become items", () => {
  assert.deepEqual(parsePastedItems("OCXO 100 MHz\tVendor A\t8\t₹21,500\r\nSMA adapters\t\t40\t\r\n"), [
    { name: "OCXO 100 MHz", supplier: "Vendor A", quantity: "8", price: "21500" },
    { name: "SMA adapters", supplier: "", quantity: "40", price: "" },
  ]);
});

test("a heading row is left out and a single column is just names", () => {
  assert.deepEqual(parsePastedItems("Item\tSupplier\tQty\tUnit price\nCable\tB\t2\t10"), [{ name: "Cable", supplier: "B", quantity: "2", price: "10" }]);
  assert.deepEqual(parsePastedItems("Resistor\n\nCapacitor").map((i) => [i.name, i.quantity]), [["Resistor", "1"], ["Capacitor", "1"]]);
});
