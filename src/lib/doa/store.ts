import { query } from "@/lib/db";
import type { Currency, DoaConfig, DoaRule, FinalLevel, PositionCode, PositionHolders, RuleBudget } from "./types";

/**
 * Reads the DoA settings from the database into the plain objects the route engine works with.
 * Inactive heads and rules are left out.
 */
export async function loadDoaConfig(): Promise<DoaConfig> {
  const [thresholds, heads, rules, positions, fx] = await Promise.all([
    query<{ key: string; label: string; amountInr: number }>(
      `SELECT key, label, amount_inr::float8 AS amount_inr FROM doa_thresholds ORDER BY sort_order, key`
    ),
    query<{
      code: string;
      label: string;
      legacyL1Enabled: boolean;
      legacyCdoEnabled: boolean;
      procurementHeadReview: boolean;
      requiresDeptCxo: boolean;
    }>(
      `SELECT code, label, legacy_l1_enabled, legacy_cdo_enabled, procurement_head_review, requires_dept_cxo
       FROM doa_expense_heads WHERE active ORDER BY sort_order, code`
    ),
    query<{
      id: string;
      expenseHead: string;
      budget: RuleBudget;
      aboveThreshold: string | null;
      upToThreshold: string | null;
      recommender: PositionCode;
      approval1: PositionCode | null;
      finalLevel: FinalLevel;
      deckRef: string | null;
      note: string | null;
    }>(
      `SELECT id, expense_head, budget, above_threshold, up_to_threshold, recommender, approval1, final_level, deck_ref, note
       FROM doa_rules WHERE active ORDER BY sort_order, id`
    ),
    query<{ code: string; label: string }>(`SELECT code, label FROM doa_positions ORDER BY sort_order, code`),
    // the latest rate for each currency
    query<{ currency: Currency; rateToInr: number }>(
      `SELECT DISTINCT ON (currency) currency, rate_to_inr::float8 AS rate_to_inr
       FROM doa_fx_rates ORDER BY currency, effective_from DESC, created_at DESC`
    ),
  ]);

  const positionLabels: Record<PositionCode, string> = {};
  for (const p of positions) positionLabels[p.code] = p.label;
  const fxToInr: DoaConfig["fxToInr"] = {};
  for (const r of fx) fxToInr[r.currency] = r.rateToInr;

  return {
    thresholds,
    heads: heads.map((h) => ({ ...h })),
    rules: rules.map(
      (r): DoaRule => ({
        id: r.id,
        expenseHead: r.expenseHead,
        budget: r.budget,
        above: r.aboveThreshold,
        upTo: r.upToThreshold,
        recommender: r.recommender,
        approval1: r.approval1,
        finalLevel: r.finalLevel,
        deckRef: r.deckRef ?? "",
        ...(r.note ? { note: r.note } : {}),
      })
    ),
    fxToInr,
    positionLabels,
  };
}

/**
 * Who holds each position for a team. The first regular holder is the primary; any other holders (and alternates) can cover.
 * A position with its own holders for the team (department CXO, BU SPOC and so on) uses those; otherwise the all-teams ones.
 */
export async function loadPositionHolders(team?: string | null): Promise<Record<PositionCode, PositionHolders | undefined>> {
  const all = await query<{ positionCode: string; userId: string; isAlternate: boolean; scopeKind: string | null }>(
    `SELECT h.position_code, h.user_id, h.is_alternate, h.scope_kind
     FROM doa_position_holders h JOIN users u ON u.id = h.user_id
     WHERE h.active AND u.status = true AND (h.scope_kind IS NULL OR (h.scope_kind = 'TEAM' AND h.scope_value = $1))
     ORDER BY h.position_code, h.is_alternate, h.created_at`,
    [team ?? ""]
  );
  const scoped: Record<string, boolean> = {};
  for (const r of all) if (r.scopeKind === "TEAM" && !r.isAlternate) scoped[r.positionCode] = true;
  const rows = all.filter((r) => (scoped[r.positionCode] ? r.scopeKind === "TEAM" : r.scopeKind === null));
  const out: Record<PositionCode, PositionHolders | undefined> = {};
  for (const row of rows) {
    const current = out[row.positionCode];
    if (!current) {
      out[row.positionCode] = { primary: row.userId, alternates: [] };
    } else if (current.alternates.indexOf(row.userId) < 0) {
      current.alternates.push(row.userId);
    }
  }
  return out;
}
