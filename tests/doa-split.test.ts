import assert from "node:assert/strict";
import test from "node:test";
import { splitFlag } from "../src/lib/doa/split";

const limits = [{ label: "5 lakh", amountInr: 500000 }, { label: "10 lakh", amountInr: 1000000 }];
const other = (amountInr: number, items: string[]) => ({ id: "x", requestId: "IN1", amountInr, items });

test("two requests for the same item that together cross a limit are flagged", () => {
  const flag = splitFlag(300000, ["Laser  Module"], [other(300000, ["laser module"])], limits);
  assert.equal(flag?.limitLabel, "5 lakh");
  assert.equal(flag?.combinedInr, 600000);
});

test("different items, or a total still under every limit, are not flagged", () => {
  assert.equal(splitFlag(300000, ["a"], [other(300000, ["b"])], limits), null);
  assert.equal(splitFlag(100000, ["a"], [other(100000, ["a"])], limits), null);
});

test("a limit one of them already exceeds is not reported as split", () => {
  assert.equal(splitFlag(100000, ["a"], [other(700000, ["a"])], limits), null);
  assert.equal(splitFlag(400000, ["a"], [other(700000, ["a"])], limits)?.limitLabel, "10 lakh");
});
