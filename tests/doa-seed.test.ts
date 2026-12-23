import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { seedDoaDefaults } from "../src/lib/doa/seed";
import { DEFAULT_HEADS, DEFAULT_POSITIONS, DEFAULT_RULES, DEFAULT_THRESHOLDS } from "../src/lib/doa/default-config";

async function recordSeed() {
  const calls: { sql: string; params: unknown[] }[] = [];
  await seedDoaDefaults(async (sql, params = []) => {
    calls.push({ sql, params });
  });
  return calls;
}

test("the seed adds every limit, position, head and rule, and never overwrites", async () => {
  const calls = await recordSeed();
  const into = (table: string) => calls.filter((c) => c.sql.includes(`INSERT INTO ${table} `));
  assert.equal(into("doa_thresholds").length, DEFAULT_THRESHOLDS.length);
  assert.equal(into("doa_positions").length, DEFAULT_POSITIONS.length);
  assert.equal(into("doa_expense_heads").length, DEFAULT_HEADS.length);
  assert.equal(into("doa_rules").length, DEFAULT_RULES.length);
  assert.ok(calls.every((c) => c.sql.includes("ON CONFLICT") && c.sql.includes("DO NOTHING")), "only adds, never updates");
});

test("the seed fills tables in an order that satisfies the foreign keys, and seeds no exchange rates", async () => {
  const calls = await recordSeed();
  const firstIndex = (table: string) => calls.findIndex((c) => c.sql.includes(`INSERT INTO ${table} `));
  assert.ok(firstIndex("doa_thresholds") < firstIndex("doa_rules"));
  assert.ok(firstIndex("doa_positions") < firstIndex("doa_rules"));
  assert.ok(firstIndex("doa_expense_heads") < firstIndex("doa_rules"));
  assert.equal(calls.filter((c) => c.sql.includes("doa_fx_rates")).length, 0, "Finance enters exchange rates");
});

test("the migration creates every table the loader and the seed use", () => {
  const sql = readFileSync("sql/migrate-doa-foundation.sql", "utf8");
  for (const table of ["doa_thresholds", "doa_positions", "doa_position_holders", "doa_expense_heads", "doa_rules", "doa_fx_rates"]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${table} `), table);
  }
  // additive only
  assert.ok(!/\b(ALTER TABLE|DROP |TRUNCATE|DELETE FROM|UPDATE \w+ SET)/i.test(sql.replace(/--.*$/gm, "")), "no change to existing tables or data");
});
