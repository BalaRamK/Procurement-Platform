import {
  FINAL_LEVEL_RANK,
  type Currency,
  type DoaConfig,
  type DoaExpenseHead,
  type DoaRule,
  type Measure,
  type Measured,
  type PositionCode,
  type PositionHolders,
  type RequestInput,
  type RequestItem,
  type ResolvedStep,
  type RoutePlan,
  type RouteStep,
  type RuleMatch,
  type StepRole,
} from "./types";

/**
 * The DoA route engine. Pure functions only (no database, no clock), so every rule can be tested directly.
 *
 *   planRoute()     request + settings  ->  matching DoA row and the ordered steps
 *   resolveRoute()  steps + holders     ->  who acts on each step; merges duplicates, skips the requester's own recommender step
 *   reworkTarget()  route + step        ->  where a "reject and redo details" goes back to
 */

export type DoaErrorCode =
  | "UNKNOWN_HEAD"
  | "NO_RULES_FOR_HEAD"
  | "NO_MATCHING_RULE"
  | "NO_ITEMS"
  | "BAD_AMOUNT"
  | "MISSING_FX_RATE"
  | "UNKNOWN_THRESHOLD";

/** An error with a code. (A property marker rather than a subclass, to behave the same under every build target.) */
export function doaError(code: DoaErrorCode, message: string) {
  return Object.assign(new Error(message), { doaErrorCode: code });
}

export function doaErrorCode(e: unknown): DoaErrorCode | null {
  return e instanceof Error ? ((e as { doaErrorCode?: DoaErrorCode }).doaErrorCode ?? null) : null;
}

export function toInr(amount: number, currency: Currency, fxToInr: DoaConfig["fxToInr"]): number {
  if (!Number.isFinite(amount) || amount <= 0) throw doaError("BAD_AMOUNT", `Amounts must be greater than zero (got ${amount}).`);
  if (currency === "INR") return amount;
  const rate = fxToInr[currency];
  if (!rate || rate <= 0) throw doaError("MISSING_FX_RATE", `No exchange rate to INR is set for ${currency}.`);
  return amount * rate;
}

/** The request total (everything, charges included) and the largest single item (charges excluded), in rupees. */
export function measureRequest(items: RequestItem[], fxToInr: DoaConfig["fxToInr"]): Measured {
  if (items.length === 0) throw doaError("NO_ITEMS", "The request has no items.");
  let total = 0;
  let largest = 0;
  let itemCount = 0;
  for (const item of items) {
    const inr = toInr(item.amount, item.currency, fxToInr);
    total += inr;
    if (!item.isCharge) {
      itemCount += 1;
      if (inr > largest) largest = inr;
    }
  }
  if (itemCount === 0) throw doaError("NO_ITEMS", "The request needs at least one item (charges alone are not enough).");
  return { totalInr: total, largestItemInr: largest, itemCount };
}

function thresholdAmounts(config: DoaConfig) {
  const out: Record<string, number> = {};
  for (const t of config.thresholds) out[t.key] = t.amountInr;
  return out;
}

function limit(key: string | null, amounts: Record<string, number>): number | null {
  if (key === null) return null;
  const value = amounts[key];
  if (value === undefined) throw doaError("UNKNOWN_THRESHOLD", `A rule refers to the limit "${key}", which is not defined.`);
  return value;
}

/** True when the amount is above the row's lower limit and at most its upper limit. A limit belongs to the lower band. */
export function amountInBand(amount: number, rule: DoaRule, amounts: Record<string, number>): boolean {
  const above = limit(rule.above, amounts);
  const upTo = limit(rule.upTo, amounts);
  return (above === null || amount > above) && (upTo === null || amount <= upTo);
}

/**
 * Finds the DoA row for a request. Both the request total and the largest single item are tested against every row; the most
 * restrictive row either one matches wins (CFO < CEO < BOARD). If two measures give rows of equal strictness, the total's wins.
 */
export function matchRule(input: RequestInput, config: DoaConfig): RuleMatch {
  const head = config.heads.find((h) => h.code === input.expenseHead);
  if (!head) throw doaError("UNKNOWN_HEAD", `Unknown expense head "${input.expenseHead}".`);

  const measured = measureRequest(input.items, config.fxToInr);
  const amounts = thresholdAmounts(config);
  const candidates = config.rules.filter((r) => r.expenseHead === input.expenseHead && (r.budget === "ANY" || r.budget === input.budget));
  if (candidates.length === 0) throw doaError("NO_RULES_FOR_HEAD", `No approval rules are set up for "${head.label}".`);

  const measures: { measure: Measure; value: number }[] = [
    { measure: "total", value: measured.totalInr },
    { measure: "largestItem", value: measured.largestItemInr },
  ];
  const matched: RuleMatch["matched"] = [];
  let best: { rule: DoaRule; measure: Measure } | null = null;
  for (const m of measures) {
    for (const r of candidates) {
      if (!amountInBand(m.value, r, amounts)) continue;
      matched.push({ ruleId: r.id, measure: m.measure });
      if (!best || FINAL_LEVEL_RANK[r.finalLevel] > FINAL_LEVEL_RANK[best.rule.finalLevel]) best = { rule: r, measure: m.measure };
    }
  }
  if (!best) throw doaError("NO_MATCHING_RULE", `No approval row covers this ${input.budget.toLowerCase()} request for "${head.label}".`);
  return { rule: best.rule, drivenBy: best.measure, matched, ...measured };
}

/**
 * The ordered steps for a matched row:
 * [legacy L1] → recommender → Approval 1 → [department CXO] → [Legal] → FC (+ Procurement/Production Head, jointly)
 * → CFO → [legacy CDO] → CEO → Board resolution.
 * When the row goes to the Board, CFO and CEO decide together (one joint group) and the Board wait comes last.
 */
export function buildRoute(
  rule: DoaRule,
  head: DoaExpenseHead,
  legalDocuments: boolean,
  labels: DoaConfig["positionLabels"] = {}
): RouteStep[] {
  const steps: RouteStep[] = [];
  const add = (role: StepRole, position: PositionCode, group: string | null = null, kind: RouteStep["kind"] = "APPROVAL") =>
    steps.push({ key: role.toLowerCase(), role, position, label: labels[position] ?? position, kind, group });

  if (head.legacyL1Enabled) add("LEGACY_L1", "L1_MANAGER");
  add("RECOMMENDER", rule.recommender);
  if (rule.approval1) add("APPROVAL1", rule.approval1);
  if (head.requiresDeptCxo) add("DEPT_CXO", "DEPT_CXO");
  if (legalDocuments) add("LEGAL", "LEGAL");

  if (head.procurementHeadReview) {
    add("FC", "FC", "fc_review");
    add("PROCUREMENT_HEAD", "PROCUREMENT_PRODUCTION_HEAD", "fc_review");
  } else {
    add("FC", "FC");
  }

  if (rule.finalLevel === "BOARD") {
    add("CFO", "CFO", "cfo_ceo");
    add("CEO", "CEO", "cfo_ceo");
    if (head.legacyCdoEnabled) add("LEGACY_CDO", "CDO");
    add("BOARD", "BOARD_RESOLUTION_UPLOADER", null, "BOARD_WAIT");
  } else {
    add("CFO", "CFO");
    if (head.legacyCdoEnabled) add("LEGACY_CDO", "CDO");
    if (rule.finalLevel === "CEO") add("CEO", "CEO");
  }
  return steps;
}

/** Match the row and build the route for a request. */
export function planRoute(input: RequestInput, config: DoaConfig): RoutePlan {
  const match = matchRule(input, config);
  const head = config.heads.find((h) => h.code === input.expenseHead) as DoaExpenseHead;
  return { ...match, steps: buildRoute(match.rule, head, input.legalDocuments, config.positionLabels) };
}

/**
 * Works out who acts on each step.
 *  - a position nobody holds is NO_HOLDER (the request cannot be submitted until it is filled; see `missing`);
 *  - the recommender step is skipped when the requester is the recommender;
 *  - no self-approval: the requester is never an assignee; an alternate acts instead, and with none the step is NO_HOLDER;
 *  - a person who already acts earlier in the route does not get the request again: their later steps are COVERED.
 * The Board step is an upload task, so it is never merged with an approval.
 */
export function resolveRoute(
  steps: RouteStep[],
  holders: Record<PositionCode, PositionHolders | undefined>,
  /** Every user id of the requester (one person can have several profiles). */
  requester: string | string[]
): { steps: ResolvedStep[]; missing: PositionCode[] } {
  const own = ([] as string[]).concat(requester);
  const isRequester = (id: string) => own.indexOf(id) >= 0;
  const actsAt: Record<string, string> = {};
  const missing: PositionCode[] = [];

  const resolved = steps.map((step): ResolvedStep => {
    const holder = holders[step.position];
    if (!holder) {
      if (missing.indexOf(step.position) < 0) missing.push(step.position);
      return { ...step, status: "NO_HOLDER", assigneeIds: [] };
    }
    if (step.role === "RECOMMENDER" && isRequester(holder.primary)) return { ...step, status: "SKIPPED_REQUESTER", assigneeIds: [] };
    // No self-approval: the requester never acts on their own request, so an alternate takes over, and with none the step has no holder.
    const people = [holder.primary].concat(holder.alternates).filter((id) => !isRequester(id));
    if (people.length === 0) {
      if (missing.indexOf(step.position) < 0) missing.push(step.position);
      return { ...step, status: "NO_HOLDER", assigneeIds: [] };
    }
    if (step.kind === "BOARD_WAIT") return { ...step, status: "PENDING", assigneeIds: people };
    // expected to be covered; the flow only counts it as covered once that person has actually approved (see workflow.activate)
    if (actsAt[people[0]]) return { ...step, status: "COVERED", assigneeIds: people, coveredBy: people[0] };
    actsAt[people[0]] = step.key;
    return { ...step, status: "PENDING", assigneeIds: people };
  });
  return { steps: resolved, missing };
}

function groupStartIndex(route: ResolvedStep[], index: number) {
  const g = route[index].group;
  return g ? route.findIndex((s) => s.group === g) : index;
}

/**
 * "Reject and redo details": after the requester corrects the request it goes back ONE step, to the previous approver, and
 * then moves forward again through the step that sent it back. Returns the step to resume at and the steps that are reopened.
 *  - the previous step is the last earlier step that someone actually acts on (skipped and covered steps do not count);
 *  - a joint group counts as one step, in both directions;
 *  - if nothing acts before the rejecting step, it returns to the rejecting step itself.
 */
export function reworkTarget(route: ResolvedStep[], rejectingKey: string): { returnToKey: string; resetKeys: string[] } {
  const rejectingIndex = route.findIndex((s) => s.key === rejectingKey);
  if (rejectingIndex < 0) throw new Error(`Step "${rejectingKey}" is not in this route.`);

  // The first step in a group (or the step itself) that someone acts on; a covered or skipped first member does not count.
  const firstActing = (groupStart: number) => {
    const g = route[groupStart].group;
    for (let i = groupStart; i < route.length; i++) {
      if (g ? route[i].group !== g : i !== groupStart) break;
      if (route[i].status === "PENDING") return i;
    }
    return groupStart;
  };

  const start = groupStartIndex(route, rejectingIndex);
  let targetStart = -1;
  for (let i = start - 1; i >= 0; i--) {
    if (route[i].status === "PENDING" && route[i].kind === "APPROVAL") {
      targetStart = groupStartIndex(route, i);
      break;
    }
  }
  // No earlier approver: back to the rejecting step itself.
  if (targetStart < 0) targetStart = start;

  return { returnToKey: route[firstActing(targetStart)].key, resetKeys: route.slice(targetStart).map((s) => s.key) };
}

/** True when two routes differ (a different step, person-position or grouping). Used after a correction. */
export function routeChanged(before: RouteStep[], after: RouteStep[]): boolean {
  const sig = (steps: RouteStep[]) => JSON.stringify(steps.map((s) => [s.key, s.position, s.group, s.kind]));
  return sig(before) !== sig(after);
}

/** The record kept with each request: which row it followed and why, for the pilot review. */
export function buildSnapshot(plan: RoutePlan, config: DoaConfig) {
  const head = config.heads.find((h) => h.code === plan.rule.expenseHead);
  return {
    ruleId: plan.rule.id,
    deckRef: plan.rule.deckRef,
    note: plan.rule.note ?? null,
    expenseHead: plan.rule.expenseHead,
    finalLevel: plan.rule.finalLevel,
    drivenBy: plan.drivenBy,
    matched: plan.matched,
    totalInr: plan.totalInr,
    largestItemInr: plan.largestItemInr,
    itemCount: plan.itemCount,
    thresholds: thresholdAmounts(config),
    fxToInr: config.fxToInr,
    switches: head
      ? {
          legacyL1Enabled: head.legacyL1Enabled,
          legacyCdoEnabled: head.legacyCdoEnabled,
          procurementHeadReview: head.procurementHeadReview,
          requiresDeptCxo: head.requiresDeptCxo,
        }
      : null,
    steps: plan.steps.map((s) => ({ key: s.key, role: s.role, position: s.position, group: s.group, kind: s.kind })),
  };
}
