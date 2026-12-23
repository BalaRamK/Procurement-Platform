/**
 * Types for the Delegation of Authority (DoA) route engine. Pure data: no database access here.
 * See docs/DOA-PLAN.md for the rules these types express.
 */

export type BudgetType = "BUDGETED" | "UNBUDGETED";
/** What a rule row applies to: one budget status, or both. */
export type RuleBudget = BudgetType | "ANY";

/** How far up a request must go. CFO < CEO < BOARD. BOARD means CFO and CEO together, then the Board resolution. */
export type FinalLevel = "CFO" | "CEO" | "BOARD";
export const FINAL_LEVEL_RANK: Record<FinalLevel, number> = { CFO: 1, CEO: 2, BOARD: 3 };

export type Currency = "INR" | "USD" | "EUR";

/** A person's role in a route, such as HEAD_INNOVATION or CFO. Settings point each one at a person. */
export type PositionCode = string;

export type DoaThreshold = { key: string; label: string; amountInr: number };

export type DoaPosition = { code: PositionCode; label: string };

export type DoaExpenseHead = {
  code: string;
  label: string;
  /** Switch: today's L1 manager step, placed before the recommender. */
  legacyL1Enabled: boolean;
  /** Switch: today's CDO step, placed right after the CFO. */
  legacyCdoEnabled: boolean;
  /** FC reviews the vendor quotes jointly with the Procurement/Production Head. */
  procurementHeadReview: boolean;
  /** IT purchases also need the CXO of the buying department. */
  requiresDeptCxo: boolean;
};

/**
 * One row of the DoA table. A request matches a row when its amount is above `above` and at most `upTo`
 * (a limit belongs to the lower band: exactly ₹10L is "below 10L").
 */
export type DoaRule = {
  id: string;
  expenseHead: string;
  budget: RuleBudget;
  /** Threshold key the amount must be greater than; null means from zero. */
  above: string | null;
  /** Threshold key the amount must not exceed; null means no upper limit. */
  upTo: string | null;
  recommender: PositionCode;
  approval1: PositionCode | null;
  finalLevel: FinalLevel;
  /** Where the row comes from in the deck, for the audit record. */
  deckRef: string;
  note?: string;
};

export type DoaConfig = {
  thresholds: DoaThreshold[];
  heads: DoaExpenseHead[];
  rules: DoaRule[];
  /** Rupees per one unit of foreign currency, for example { USD: 83.5, EUR: 90 }. INR is always 1. */
  fxToInr: Partial<Record<Currency, number>>;
  positionLabels: Record<PositionCode, string>;
};

export type RequestItem = {
  /** Line total (price × quantity) in `currency`. */
  amount: number;
  currency: Currency;
  /** Duty, freight and similar: counted in the total but not as an item for the largest-item test. */
  isCharge?: boolean;
};

export type RequestInput = {
  expenseHead: string;
  budget: BudgetType;
  items: RequestItem[];
  /** "Documents for Legal": adds a Legal approval before the FC review. */
  legalDocuments: boolean;
};

export type Measure = "total" | "largestItem";

export type Measured = { totalInr: number; largestItemInr: number; itemCount: number };

export type RuleMatch = {
  rule: DoaRule;
  /** Which measure produced the row that won. */
  drivenBy: Measure;
  /** Every row that matched, by measure, for the audit record. */
  matched: { ruleId: string; measure: Measure }[];
} & Measured;

export type StepRole =
  | "LEGACY_L1"
  | "RECOMMENDER"
  | "APPROVAL1"
  | "DEPT_CXO"
  | "LEGAL"
  | "FC"
  | "PROCUREMENT_HEAD"
  | "CFO"
  | "LEGACY_CDO"
  | "CEO"
  | "BOARD";

export type RouteStep = {
  /** Unique within a route. */
  key: string;
  role: StepRole;
  position: PositionCode;
  label: string;
  kind: "APPROVAL" | "BOARD_WAIT";
  /** Steps sharing a group are decided together and all of them must approve. */
  group: string | null;
};

export type PositionHolders = { primary: string; alternates: string[] };

export type StepStatus = "PENDING" | "SKIPPED_REQUESTER" | "COVERED" | "NO_HOLDER";

export type ResolvedStep = RouteStep & {
  status: StepStatus;
  /** The person expected to act, and anyone who can cover. Empty unless PENDING. */
  assigneeIds: string[];
  /** For COVERED steps: the person whose earlier approval covers this one. */
  coveredBy?: string;
};

export type RoutePlan = RuleMatch & {
  steps: RouteStep[];
};
