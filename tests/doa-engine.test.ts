import assert from "node:assert/strict";
import test from "node:test";
import { defaultConfig, DEFAULT_POSITIONS } from "../src/lib/doa/default-config";
import {
  buildSnapshot,
  doaErrorCode,
  matchRule,
  measureRequest,
  planRoute,
  reworkTarget,
  resolveRoute,
  routeChanged,
  toInr,
} from "../src/lib/doa/engine";
import type { BudgetType, DoaConfig, PositionHolders, RequestInput, RequestItem } from "../src/lib/doa/types";

const LAKH = 100_000;
const CRORE = 10_000_000;

const cfg = defaultConfig();
const inr = (amount: number, isCharge = false): RequestItem => ({ amount, currency: "INR", isCharge });
const req = (expenseHead: string, budget: BudgetType, items: RequestItem[], legalDocuments = false): RequestInput => ({
  expenseHead,
  budget,
  items,
  legalDocuments,
});
const positions = (input: RequestInput, config: DoaConfig = cfg) => planRoute(input, config).steps.map((s) => s.position);
const level = (input: RequestInput) => matchRule(input, cfg).rule.finalLevel;

/** Holders for a route, one person per position unless overridden: "u-<position>". */
function holders(overrides: Record<string, string | PositionHolders | null> = {}) {
  const out: Record<string, PositionHolders | undefined> = {};
  for (const p of DEFAULT_POSITIONS) out[p.code] = { primary: `u-${p.code}`, alternates: [] };
  for (const key of Object.keys(overrides)) {
    const v = overrides[key];
    out[key] = v === null ? undefined : typeof v === "string" ? { primary: v, alternates: [] } : v;
  }
  return out;
}

// ---- The eight worked examples from docs/DOA-PLAN.md ----

test("example 1: Innovation, budgeted, exactly ₹10L is below 10L and stops at the CFO", () => {
  const input = req("INNOVATION_RD", "BUDGETED", [inr(10 * LAKH)]);
  const plan = planRoute(input, cfg);
  assert.equal(plan.rule.finalLevel, "CFO");
  assert.deepEqual(positions(input), ["FUNCTIONAL_SPOC", "HEAD_INNOVATION", "FC", "PROCUREMENT_PRODUCTION_HEAD", "CFO"]);
});

test("example 2: Innovation, budgeted, ₹10,00,001 goes to the CEO", () => {
  const input = req("INNOVATION_RD", "BUDGETED", [inr(10 * LAKH + 1)]);
  assert.deepEqual(positions(input), ["HEAD_INNOVATION", "CTO", "FC", "PROCUREMENT_PRODUCTION_HEAD", "CFO", "CEO"]);
});

test("example 3: BU, 40 items of ₹8L (₹3.2 Cr) follows the total to the CEO", () => {
  const input = req("BU_RELATED", "BUDGETED", Array.from({ length: 40 }, () => inr(8 * LAKH)));
  const match = matchRule(input, cfg);
  assert.equal(match.rule.finalLevel, "CEO");
  assert.equal(match.drivenBy, "total");
  assert.equal(match.totalInr, 40 * 8 * LAKH);
  assert.equal(match.largestItemInr, 8 * LAKH);
  // by item alone it would have been the CFO row, and both rows were recorded
  assert.deepEqual(
    match.matched.map((m) => `${m.measure}:${m.ruleId}`).sort(),
    ["largestItem:BU_RELATED|BUDGETED|0|L10", "total:BU_RELATED|BUDGETED|L10|max"]
  );
  assert.deepEqual(positions(input), ["BU_SPOC", "BU_HEAD", "FC", "PROCUREMENT_PRODUCTION_HEAD", "CFO", "CEO"]);
});

test("example 4: Innovation, 5 items of ₹30L (₹1.5 Cr) goes to the Board on the total", () => {
  const input = req("INNOVATION_RD", "BUDGETED", Array.from({ length: 5 }, () => inr(30 * LAKH)));
  const plan = planRoute(input, cfg);
  assert.equal(plan.rule.finalLevel, "BOARD");
  assert.equal(plan.drivenBy, "total");
  assert.deepEqual(plan.steps.map((s) => s.position), [
    "HEAD_INNOVATION", "CTO", "FC", "PROCUREMENT_PRODUCTION_HEAD", "CFO", "CEO", "BOARD_RESOLUTION_UPLOADER",
  ]);
  // CFO and CEO decide together; the Board step is an upload wait
  assert.equal(plan.steps.find((s) => s.role === "CFO")?.group, "cfo_ceo");
  assert.equal(plan.steps.find((s) => s.role === "CEO")?.group, "cfo_ceo");
  assert.equal(plan.steps[plan.steps.length - 1].kind, "BOARD_WAIT");
});

test("example 5: Admin, exactly ₹1 Cr is not above ₹1 Cr: CEO, no Board; one rupee more goes to the Board", () => {
  assert.deepEqual(positions(req("GENERAL_ADMIN", "BUDGETED", [inr(CRORE)])), ["ADMIN_MANAGER", "FC", "CFO", "CEO"]);
  assert.equal(level(req("GENERAL_ADMIN", "BUDGETED", [inr(CRORE + 1)])), "BOARD");
});

test("example 6: Innovation, unbudgeted, exactly ₹2L stops at the CFO; ₹2.1L goes to the CEO", () => {
  assert.equal(level(req("INNOVATION_RD", "UNBUDGETED", [inr(2 * LAKH)])), "CFO");
  assert.equal(level(req("INNOVATION_RD", "UNBUDGETED", [inr(2.1 * LAKH)])), "CEO");
  assert.equal(level(req("INNOVATION_RD", "UNBUDGETED", [inr(1.5 * CRORE)])), "BOARD");
});

test("example 7: Marketing, unbudgeted, ₹50,000 goes to the CEO, with no Approval 1", () => {
  assert.deepEqual(positions(req("CORPORATE_MARKETING", "UNBUDGETED", [inr(50_000)])), ["CMO", "FC", "CFO", "CEO"]);
});

test("example 8: IT, budgeted, ₹3L also needs the buying department's CXO", () => {
  assert.deepEqual(positions(req("IT", "BUDGETED", [inr(3 * LAKH)])), ["IT_MANAGER", "DEPT_CXO", "FC", "CFO"]);
});

// ---- Limits on both sides, every head ----

const limitCases: { head: string; budget: BudgetType; limit: number; below: string; above: string }[] = [
  { head: "INNOVATION_RD", budget: "BUDGETED", limit: 10 * LAKH, below: "CFO", above: "CEO" },
  { head: "INNOVATION_RD", budget: "BUDGETED", limit: CRORE, below: "CEO", above: "BOARD" },
  { head: "PRODUCT_ENGINEERING", budget: "BUDGETED", limit: 5 * LAKH, below: "CFO", above: "CEO" },
  { head: "PRODUCT_ENGINEERING", budget: "BUDGETED", limit: 50 * LAKH, below: "CEO", above: "BOARD" },
  { head: "BU_RELATED", budget: "BUDGETED", limit: 10 * LAKH, below: "CFO", above: "CEO" },
  { head: "PROCUREMENT_REVENUE", budget: "BUDGETED", limit: 10 * LAKH, below: "CFO", above: "CEO" },
  { head: "CORPORATE_MARKETING", budget: "BUDGETED", limit: 2 * LAKH, below: "CFO", above: "CEO" },
  { head: "GENERAL_ADMIN", budget: "BUDGETED", limit: 5 * LAKH, below: "CFO", above: "CEO" },
  { head: "GENERAL_ADMIN", budget: "BUDGETED", limit: CRORE, below: "CEO", above: "BOARD" },
  { head: "IT", budget: "BUDGETED", limit: 5 * LAKH, below: "CFO", above: "CEO" },
  { head: "IT", budget: "BUDGETED", limit: CRORE, below: "CEO", above: "BOARD" },
];
for (const c of limitCases) {
  test(`limit ${c.limit} for ${c.head}: exactly the limit is ${c.below}, one rupee more is ${c.above}`, () => {
    assert.equal(level(req(c.head, c.budget, [inr(c.limit)])), c.below);
    assert.equal(level(req(c.head, c.budget, [inr(c.limit + 1)])), c.above);
  });
}

test("any unbudgeted request reaches at least the CEO for every head except Innovation below ₹2L", () => {
  for (const head of ["PRODUCT_ENGINEERING", "BU_RELATED", "PROCUREMENT_REVENUE", "CORPORATE_MARKETING", "GENERAL_ADMIN", "IT"]) {
    assert.equal(level(req(head, "UNBUDGETED", [inr(1_000)])), "CEO", head);
  }
  assert.equal(level(req("INNOVATION_RD", "UNBUDGETED", [inr(1_000)])), "CFO");
});

test("routes for the other heads follow the deck", () => {
  assert.deepEqual(positions(req("PRODUCT_ENGINEERING", "BUDGETED", [inr(4 * LAKH)])), ["FUNCTIONAL_SPOC", "EGOS", "FC", "PROCUREMENT_PRODUCTION_HEAD", "CFO"]);
  assert.deepEqual(positions(req("PRODUCT_ENGINEERING", "BUDGETED", [inr(20 * LAKH)])), ["EGOS", "CPO", "FC", "PROCUREMENT_PRODUCTION_HEAD", "CFO", "CEO"]);
  assert.deepEqual(positions(req("PROCUREMENT_REVENUE", "BUDGETED", [inr(5 * LAKH)])), ["PURCHASE_EXECUTIVE", "CDO", "FC", "PROCUREMENT_PRODUCTION_HEAD", "CFO"]);
});

test("no amount leaves a gap: every head and budget status matches a row from ₹1 to ₹100 Cr", () => {
  const amounts = [1, 50_000, 2 * LAKH, 2 * LAKH + 1, 5 * LAKH, 5 * LAKH + 1, 10 * LAKH, 10 * LAKH + 1, 50 * LAKH, 50 * LAKH + 1, CRORE, CRORE + 1, 5 * CRORE, 100 * CRORE];
  for (const head of cfg.heads) {
    for (const budget of ["BUDGETED", "UNBUDGETED"] as BudgetType[]) {
      for (const amount of amounts) {
        assert.doesNotThrow(() => matchRule(req(head.code, budget, [inr(amount)]), cfg), `${head.code} ${budget} ${amount}`);
      }
    }
  }
});

test("the starting rules are consistent: every limit and position they use exists", () => {
  const thresholds = cfg.thresholds.map((t) => t.key);
  const heads = cfg.heads.map((h) => h.code);
  const known = DEFAULT_POSITIONS.map((p) => p.code);
  const ids = cfg.rules.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, "rule ids are unique");
  for (const r of cfg.rules) {
    assert.ok(heads.includes(r.expenseHead), r.id);
    assert.ok(r.above === null || thresholds.includes(r.above), r.id);
    assert.ok(r.upTo === null || thresholds.includes(r.upTo), r.id);
    assert.ok(known.includes(r.recommender), r.id);
    assert.ok(r.approval1 === null || known.includes(r.approval1), r.id);
  }
});

// ---- Amounts ----

test("charges count toward the total but not as the largest item", () => {
  const m = measureRequest([inr(9 * LAKH), inr(2 * LAKH, true)], cfg.fxToInr);
  assert.equal(m.totalInr, 11 * LAKH);
  assert.equal(m.largestItemInr, 9 * LAKH);
  assert.equal(m.itemCount, 1);
  assert.equal(level(req("BU_RELATED", "BUDGETED", [inr(9 * LAKH), inr(2 * LAKH, true)])), "CEO");
});

test("USD and EUR are converted at the rate in the settings", () => {
  const config: DoaConfig = { ...cfg, fxToInr: { USD: 100, EUR: 110 } };
  assert.equal(toInr(12_000, "USD", config.fxToInr), 1_200_000);
  const input = req("BU_RELATED", "BUDGETED", [{ amount: 12_000, currency: "USD" }]);
  const match = matchRule(input, config);
  assert.equal(match.totalInr, 1_200_000);
  assert.equal(match.rule.finalLevel, "CEO");
});

test("errors carry a code", () => {
  const code = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return doaErrorCode(e);
    }
    return null;
  };
  assert.equal(code(() => toInr(100, "USD", {})), "MISSING_FX_RATE");
  assert.equal(code(() => measureRequest([], cfg.fxToInr)), "NO_ITEMS");
  assert.equal(code(() => measureRequest([inr(1000, true)], cfg.fxToInr)), "NO_ITEMS");
  assert.equal(code(() => toInr(0, "INR", {})), "BAD_AMOUNT");
  assert.equal(code(() => matchRule(req("NOPE", "BUDGETED", [inr(1)]), cfg)), "UNKNOWN_HEAD");
  assert.equal(code(() => matchRule(req("IT", "BUDGETED", [inr(1)]), { ...cfg, rules: [] })), "NO_RULES_FOR_HEAD");
  assert.equal(code(() => matchRule(req("IT", "BUDGETED", [inr(1)]), { ...cfg, rules: cfg.rules.filter((r) => r.id !== "IT|BUDGETED|0|L5") })), "NO_MATCHING_RULE");
});

// ---- Route building ----

test("Legal comes before the FC review when there are documents for Legal", () => {
  const p = positions(req("GENERAL_ADMIN", "BUDGETED", [inr(3 * LAKH)], true));
  assert.deepEqual(p, ["ADMIN_MANAGER", "LEGAL", "FC", "CFO"]);
});

test("the legacy L1 and CDO switches add today's steps", () => {
  const config: DoaConfig = {
    ...cfg,
    heads: cfg.heads.map((h) => (h.code === "BU_RELATED" ? { ...h, legacyL1Enabled: true, legacyCdoEnabled: true } : h)),
  };
  assert.deepEqual(positions(req("BU_RELATED", "BUDGETED", [inr(20 * LAKH)]), config), [
    "L1_MANAGER", "BU_SPOC", "BU_HEAD", "FC", "PROCUREMENT_PRODUCTION_HEAD", "CFO", "CDO", "CEO",
  ]);
  // BU has no Board row in the deck, so even ₹2 Cr stops at the CEO
  assert.deepEqual(positions(req("BU_RELATED", "BUDGETED", [inr(2 * CRORE)]), config).slice(-3), ["CFO", "CDO", "CEO"]);
  // on a Board route the CDO step comes after the CFO + CEO pair and before the Board wait
  const admin: DoaConfig = { ...cfg, heads: cfg.heads.map((h) => (h.code === "GENERAL_ADMIN" ? { ...h, legacyCdoEnabled: true } : h)) };
  assert.deepEqual(positions(req("GENERAL_ADMIN", "BUDGETED", [inr(2 * CRORE)]), admin).slice(-3), ["CEO", "CDO", "BOARD_RESOLUTION_UPLOADER"]);
});

test("switching the Procurement/Production Head review off leaves a plain FC step", () => {
  const config: DoaConfig = { ...cfg, heads: cfg.heads.map((h) => (h.code === "INNOVATION_RD" ? { ...h, procurementHeadReview: false } : h)) };
  const steps = planRoute(req("INNOVATION_RD", "BUDGETED", [inr(5 * LAKH)]), config).steps;
  assert.deepEqual(steps.map((s) => s.position), ["FUNCTIONAL_SPOC", "HEAD_INNOVATION", "FC", "CFO"]);
  assert.equal(steps.find((s) => s.role === "FC")?.group, null);
});

test("the FC review and the Procurement/Production Head decide together", () => {
  const steps = planRoute(req("INNOVATION_RD", "BUDGETED", [inr(5 * LAKH)]), cfg).steps;
  assert.equal(steps.find((s) => s.role === "FC")?.group, "fc_review");
  assert.equal(steps.find((s) => s.role === "PROCUREMENT_HEAD")?.group, "fc_review");
});

test("changing a limit in the settings changes the route without code changes", () => {
  const config: DoaConfig = { ...cfg, thresholds: cfg.thresholds.map((t) => (t.key === "L10" ? { ...t, amountInr: 20 * LAKH } : t)) };
  assert.equal(matchRule(req("BU_RELATED", "BUDGETED", [inr(15 * LAKH)]), cfg).rule.finalLevel, "CEO");
  assert.equal(matchRule(req("BU_RELATED", "BUDGETED", [inr(15 * LAKH)]), config).rule.finalLevel, "CFO");
});

test("the audit snapshot records the row, both amounts and the settings used", () => {
  const input = req("INNOVATION_RD", "BUDGETED", Array.from({ length: 5 }, () => inr(30 * LAKH)));
  const snap = buildSnapshot(planRoute(input, cfg), cfg);
  assert.equal(snap.ruleId, "INNOVATION_RD|ANY|CR1|max");
  assert.equal(snap.drivenBy, "total");
  assert.equal(snap.totalInr, 150 * LAKH);
  assert.equal(snap.largestItemInr, 30 * LAKH);
  assert.equal(snap.thresholds.CR1, CRORE);
  assert.ok(snap.steps.length > 0);
});

// ---- Who acts ----

test("the requester who is the recommender skips that step", () => {
  const { steps } = resolveRoute(planRoute(req("INNOVATION_RD", "BUDGETED", [inr(5 * LAKH)]), cfg).steps, holders(), "u-FUNCTIONAL_SPOC");
  assert.equal(steps[0].status, "SKIPPED_REQUESTER");
  assert.equal(steps[1].status, "PENDING");
});

test("a position nobody holds blocks the route and is reported", () => {
  const { steps, missing } = resolveRoute(planRoute(req("INNOVATION_RD", "BUDGETED", [inr(5 * LAKH)]), cfg).steps, holders({ HEAD_INNOVATION: null }), "u-req");
  assert.deepEqual(missing, ["HEAD_INNOVATION"]);
  assert.equal(steps.find((s) => s.role === "APPROVAL1")?.status, "NO_HOLDER");
});

test("one approval per person: a later step held by the same person is covered", () => {
  const route = planRoute(req("INNOVATION_RD", "BUDGETED", [inr(20 * LAKH)]), cfg).steps; // head → CTO → FC → proc → CFO → CEO
  const { steps } = resolveRoute(route, holders({ HEAD_INNOVATION: "same", CFO: "same" }), "u-req");
  const cfo = steps.find((s) => s.role === "CFO");
  assert.equal(cfo?.status, "COVERED");
  assert.equal(cfo?.coveredBy, "same");
  assert.equal(steps.find((s) => s.role === "RECOMMENDER")?.status, "PENDING");
});

test("alternates are included for the step's holder, and the Board wait is never merged", () => {
  const route = planRoute(req("GENERAL_ADMIN", "BUDGETED", [inr(2 * CRORE)]), cfg).steps;
  const { steps } = resolveRoute(route, holders({ CEO: { primary: "ceo", alternates: ["ceo-backup"] }, BOARD_RESOLUTION_UPLOADER: "ceo" }), "u-req");
  assert.deepEqual(steps.find((s) => s.role === "CEO")?.assigneeIds, ["ceo", "ceo-backup"]);
  const board = steps[steps.length - 1];
  assert.equal(board.status, "PENDING");
  assert.deepEqual(board.assigneeIds, ["ceo"]);
});

test("no self-approval: a requester who holds a later step is replaced by that step's alternate", () => {
  const route = planRoute(req("INNOVATION_RD", "BUDGETED", [inr(5 * LAKH)]), cfg).steps;
  const { steps, missing } = resolveRoute(route, holders({ CFO: { primary: "u-req", alternates: ["cfo-backup"] } }), "u-req");
  assert.deepEqual(steps.find((s) => s.role === "CFO")?.assigneeIds, ["cfo-backup"]);
  assert.deepEqual(missing, []);
});

test("no self-approval: a requester who holds a step with no alternate leaves it without a holder", () => {
  const route = planRoute(req("INNOVATION_RD", "BUDGETED", [inr(5 * LAKH)]), cfg).steps;
  const { steps, missing } = resolveRoute(route, holders({ CFO: "u-req" }), "u-req");
  assert.equal(steps.find((s) => s.role === "CFO")?.status, "NO_HOLDER");
  assert.deepEqual(missing, ["CFO"]);
});

test("no self-approval: the requester is never listed as an alternate either", () => {
  const route = planRoute(req("GENERAL_ADMIN", "BUDGETED", [inr(2 * CRORE)]), cfg).steps;
  const { steps } = resolveRoute(route, holders({ CEO: { primary: "ceo", alternates: ["u-req", "ceo-backup"] } }), "u-req");
  assert.deepEqual(steps.find((s) => s.role === "CEO")?.assigneeIds, ["ceo", "ceo-backup"]);
});

// ---- Reject and redo details: back one step ----

function resolved(input: RequestInput, overrides: Parameters<typeof holders>[0] = {}, requester = "u-req") {
  return resolveRoute(planRoute(input, cfg).steps, holders(overrides), requester).steps;
}
const innovationLow = req("INNOVATION_RD", "BUDGETED", [inr(5 * LAKH)]); // recommender, approval1, fc+proc (group), cfo

test("redo: the CFO sends it back, it returns to the FC review group", () => {
  const r = reworkTarget(resolved(innovationLow), "cfo");
  assert.equal(r.returnToKey, "fc");
  assert.deepEqual(r.resetKeys, ["fc", "procurement_head", "cfo"]);
});

test("redo: Approval 1 sends it back, it returns to the recommender", () => {
  assert.equal(reworkTarget(resolved(innovationLow), "approval1").returnToKey, "recommender");
});

test("redo: the first step sends it back, it returns to the same step", () => {
  const r = reworkTarget(resolved(innovationLow), "recommender");
  assert.equal(r.returnToKey, "recommender");
  assert.equal(r.resetKeys[0], "recommender");
});

test("redo: a member of a joint group sends it back, it goes to the step before the group", () => {
  assert.equal(reworkTarget(resolved(innovationLow), "procurement_head").returnToKey, "approval1");
});

test("redo: when CFO and CEO decide together, either one sends it back to the step before the pair", () => {
  const board = req("GENERAL_ADMIN", "BUDGETED", [inr(2 * CRORE)]); // recommender, fc, cfo+ceo, board
  const steps = resolved(board);
  assert.equal(reworkTarget(steps, "ceo").returnToKey, "fc");
  assert.equal(reworkTarget(steps, "cfo").returnToKey, "fc");
  assert.deepEqual(reworkTarget(steps, "ceo").resetKeys, ["fc", "cfo", "ceo", "board"]);
});

test("redo: steps covered by one person's earlier approval are not counted as 'the previous step'", () => {
  // Head Innovation and the FC are the same person, so the FC step is covered; the Procurement Head is the previous step for the CFO
  const steps = resolved(innovationLow, { HEAD_INNOVATION: "same", FC: "same" });
  assert.equal(steps.find((s) => s.role === "FC")?.status, "COVERED");
  assert.equal(reworkTarget(steps, "cfo").returnToKey, "procurement_head");
});

test("redo: with the requester skipping the recommender, Approval 1 returns to itself", () => {
  const steps = resolved(innovationLow, {}, "u-FUNCTIONAL_SPOC");
  assert.equal(reworkTarget(steps, "approval1").returnToKey, "approval1");
});

test("redo: an unknown step is an error", () => {
  assert.throws(() => reworkTarget(resolved(innovationLow), "nope"));
});

test("after a correction, the route is compared to decide whether approvals still stand", () => {
  const before = planRoute(innovationLow, cfg).steps;
  assert.equal(routeChanged(before, planRoute(innovationLow, cfg).steps), false);
  assert.equal(routeChanged(before, planRoute(req("INNOVATION_RD", "BUDGETED", [inr(20 * LAKH)]), cfg).steps), true);
  assert.equal(routeChanged(before, planRoute({ ...innovationLow, legalDocuments: true }, cfg).steps), true);
  assert.equal(routeChanged(before, planRoute({ ...innovationLow, budget: "UNBUDGETED" }, cfg).steps), true);
});
