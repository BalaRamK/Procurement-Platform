import { DEFAULT_HEADS, DEFAULT_POSITIONS, DEFAULT_RULES, DEFAULT_THRESHOLDS } from "./default-config";

/** Runs one SQL statement. Passed in so this works with a pool, a client or the app's query helper. */
export type RunSql = (text: string, params?: unknown[]) => Promise<unknown>;

/**
 * Puts the deck's limits, positions, expense heads and rules into the DoA tables. It only ADDS what is missing
 * (ON CONFLICT DO NOTHING), so values an admin has changed are never overwritten. Exchange rates are not seeded:
 * Finance enters them.
 */
export async function seedDoaDefaults(run: RunSql) {
  for (let i = 0; i < DEFAULT_THRESHOLDS.length; i++) {
    const t = DEFAULT_THRESHOLDS[i];
    await run(`INSERT INTO doa_thresholds (key, label, amount_inr, sort_order) VALUES ($1, $2, $3, $4) ON CONFLICT (key) DO NOTHING`, [
      t.key, t.label, t.amountInr, i,
    ]);
  }
  for (let i = 0; i < DEFAULT_POSITIONS.length; i++) {
    const p = DEFAULT_POSITIONS[i];
    await run(`INSERT INTO doa_positions (code, label, sort_order) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING`, [p.code, p.label, i]);
  }
  for (let i = 0; i < DEFAULT_HEADS.length; i++) {
    const h = DEFAULT_HEADS[i];
    await run(
      `INSERT INTO doa_expense_heads (code, label, legacy_l1_enabled, legacy_cdo_enabled, procurement_head_review, requires_dept_cxo, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (code) DO NOTHING`,
      [h.code, h.label, h.legacyL1Enabled, h.legacyCdoEnabled, h.procurementHeadReview, h.requiresDeptCxo, i]
    );
  }
  for (let i = 0; i < DEFAULT_RULES.length; i++) {
    const r = DEFAULT_RULES[i];
    await run(
      `INSERT INTO doa_rules (id, expense_head, budget, above_threshold, up_to_threshold, recommender, approval1, final_level, deck_ref, note, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (id) DO NOTHING`,
      [r.id, r.expenseHead, r.budget, r.above, r.upTo, r.recommender, r.approval1, r.finalLevel, r.deckRef, r.note ?? null, i]
    );
  }
}
