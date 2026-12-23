import type { BudgetType, DoaConfig, DoaExpenseHead, DoaPosition, DoaRule, DoaThreshold, FinalLevel, PositionCode, RuleBudget } from "./types";

/**
 * The Capex rules from QNu_DOA_Matrix_Final_19Nov26.pptx (slides 6–12; limits on 16–17), as data. This is only the starting
 * content for the database tables: once seeded, admins edit the tables and this file is not used at run time.
 *
 * Bands: a limit belongs to the LOWER band (exactly ₹10L is "below 10L").
 */

const LAKH = 100_000;
const CRORE = 10_000_000;

export const DEFAULT_THRESHOLDS: DoaThreshold[] = [
  { key: "L2", label: "₹2 lakh", amountInr: 2 * LAKH },
  { key: "L5", label: "₹5 lakh", amountInr: 5 * LAKH },
  { key: "L10", label: "₹10 lakh", amountInr: 10 * LAKH },
  { key: "L50", label: "₹50 lakh", amountInr: 50 * LAKH },
  { key: "CR1", label: "₹1 crore", amountInr: CRORE },
];

export const DEFAULT_POSITIONS: DoaPosition[] = [
  { code: "FUNCTIONAL_SPOC", label: "Functional SPOC" },
  { code: "HEAD_INNOVATION", label: "Head Innovation" },
  { code: "CTO", label: "CTO" },
  { code: "EGOS", label: "EGOs" },
  { code: "CPO", label: "CPO" },
  { code: "BU_SPOC", label: "BU SPOC" },
  { code: "BU_HEAD", label: "BU Head" },
  { code: "PURCHASE_EXECUTIVE", label: "Purchase Executive" },
  { code: "CDO", label: "CDO" },
  { code: "CMO", label: "CMO" },
  { code: "ADMIN_MANAGER", label: "Admin Manager" },
  { code: "IT_MANAGER", label: "IT Manager" },
  { code: "DEPT_CXO", label: "CXO of the requesting department" },
  { code: "LEGAL", label: "Legal" },
  { code: "FC", label: "FC (Finance Controller)" },
  { code: "PROCUREMENT_PRODUCTION_HEAD", label: "Procurement/Production Head" },
  { code: "CFO", label: "CFO" },
  { code: "CEO", label: "CEO" },
  { code: "BOARD_RESOLUTION_UPLOADER", label: "Board resolution uploader" },
  { code: "L1_MANAGER", label: "L1 manager (current process)" },
];

const head = (code: string, label: string, over: Partial<DoaExpenseHead> = {}): DoaExpenseHead => ({
  code,
  label,
  legacyL1Enabled: false,
  legacyCdoEnabled: false,
  procurementHeadReview: false,
  requiresDeptCxo: false,
  ...over,
});

export const DEFAULT_HEADS: DoaExpenseHead[] = [
  head("INNOVATION_RD", "Innovation R&D", { procurementHeadReview: true }),
  head("PRODUCT_ENGINEERING", "Product Engineering", { procurementHeadReview: true }),
  head("BU_RELATED", "BU-related", { procurementHeadReview: true }),
  head("PROCUREMENT_REVENUE", "Procurement (revenue-related)", { procurementHeadReview: true }),
  head("CORPORATE_MARKETING", "Corporate Marketing"),
  head("GENERAL_ADMIN", "General Admin"),
  head("IT", "IT", { requiresDeptCxo: true }),
];

function rule(
  expenseHead: string,
  budget: RuleBudget,
  above: string | null,
  upTo: string | null,
  recommender: PositionCode,
  approval1: PositionCode | null,
  finalLevel: FinalLevel,
  deckRef: string,
  note?: string
): DoaRule {
  return {
    id: `${expenseHead}|${budget}|${above ?? "0"}|${upTo ?? "max"}`,
    expenseHead,
    budget,
    above,
    upTo,
    recommender,
    approval1,
    finalLevel,
    deckRef,
    ...(note ? { note } : {}),
  };
}

const B: BudgetType = "BUDGETED";
const U: BudgetType = "UNBUDGETED";

export const DEFAULT_RULES: DoaRule[] = [
  // Innovation R&D (slide 6)
  rule("INNOVATION_RD", B, null, "L10", "FUNCTIONAL_SPOC", "HEAD_INNOVATION", "CFO", "Slide 6, Capex below 10L"),
  rule("INNOVATION_RD", U, null, "L2", "FUNCTIONAL_SPOC", "HEAD_INNOVATION", "CFO", "Slide 6, unbudgeted below 2L"),
  rule("INNOVATION_RD", B, "L10", "CR1", "HEAD_INNOVATION", "CTO", "CEO", "Slide 6, Capex above 10L up to 1 Cr"),
  rule("INNOVATION_RD", "ANY", "CR1", null, "HEAD_INNOVATION", "CTO", "BOARD", "Slides 6 and 17, above 1 Cr (single item in the deck; total also tested)"),
  rule("INNOVATION_RD", U, "L2", null, "HEAD_INNOVATION", "CTO", "CEO", "Slide 6, unbudgeted above 2L"),

  // Product Engineering (slide 7)
  rule("PRODUCT_ENGINEERING", B, null, "L5", "FUNCTIONAL_SPOC", "EGOS", "CFO", "Slide 7, Capex below 5L"),
  rule("PRODUCT_ENGINEERING", B, "L5", "L50", "EGOS", "CPO", "CEO", "Slide 7, Capex above 5L to 50L"),
  rule(
    "PRODUCT_ENGINEERING", "ANY", "L50", null, "EGOS", "CPO", "BOARD", "Slides 7 and 17, above 50L (single item in the deck; total also tested)",
    "The deck shows Functional SPOC as the recommender for this row; EGOs is proposed because the band below uses EGOs. To be confirmed."
  ),
  rule("PRODUCT_ENGINEERING", U, null, null, "EGOS", "CPO", "CEO", "Slide 7, any unbudgeted"),

  // BU-related (slide 8)
  rule("BU_RELATED", B, null, "L10", "BU_SPOC", "BU_HEAD", "CFO", "Slide 8, Capex below 10L"),
  rule("BU_RELATED", B, "L10", null, "BU_SPOC", "BU_HEAD", "CEO", "Slide 8, Capex above 10L"),
  rule("BU_RELATED", U, null, null, "BU_SPOC", "BU_HEAD", "CEO", "Slide 8, any unbudgeted"),

  // Procurement, revenue-related (slide 9)
  rule("PROCUREMENT_REVENUE", B, null, "L10", "PURCHASE_EXECUTIVE", "CDO", "CFO", "Slide 9, Capex below 10L"),
  rule("PROCUREMENT_REVENUE", B, "L10", null, "PURCHASE_EXECUTIVE", "CDO", "CEO", "Slide 9, Capex above 10L"),
  rule("PROCUREMENT_REVENUE", U, null, null, "PURCHASE_EXECUTIVE", "CDO", "CEO", "Slide 9, any unbudgeted"),

  // Corporate Marketing (slide 10): no Approval 1
  rule("CORPORATE_MARKETING", B, null, "L2", "CMO", null, "CFO", "Slide 10, Capex below 2L"),
  rule("CORPORATE_MARKETING", B, "L2", null, "CMO", null, "CEO", "Slide 10, Capex above 2L"),
  rule("CORPORATE_MARKETING", U, null, null, "CMO", null, "CEO", "Slide 10, any unbudgeted"),

  // General Admin (slide 11): no Approval 1
  rule("GENERAL_ADMIN", B, null, "L5", "ADMIN_MANAGER", null, "CFO", "Slide 11, Capex below 5L"),
  rule("GENERAL_ADMIN", B, "L5", "CR1", "ADMIN_MANAGER", null, "CEO", "Slide 11, Capex above 5L up to 1 Cr"),
  rule("GENERAL_ADMIN", "ANY", "CR1", null, "ADMIN_MANAGER", null, "BOARD", "Slides 11 and 17, Capex above 1 Cr"),
  rule("GENERAL_ADMIN", U, null, null, "ADMIN_MANAGER", null, "CEO", "Slide 11, any unbudgeted"),

  // IT (slide 12): no Approval 1; the buying department's CXO is added by the head's switch
  rule("IT", B, null, "L5", "IT_MANAGER", null, "CFO", "Slide 12, Capex below 5L"),
  rule("IT", B, "L5", "CR1", "IT_MANAGER", null, "CEO", "Slide 12, Capex above 5L up to 1 Cr"),
  rule("IT", "ANY", "CR1", null, "IT_MANAGER", null, "BOARD", "Slides 12 and 17, Capex above 1 Cr"),
  rule("IT", U, null, null, "IT_MANAGER", null, "CEO", "Slide 12, any unbudgeted"),
];

export function defaultConfig(): DoaConfig {
  const labels: Record<PositionCode, string> = {};
  for (const p of DEFAULT_POSITIONS) labels[p.code] = p.label;
  return {
    thresholds: DEFAULT_THRESHOLDS,
    heads: DEFAULT_HEADS,
    rules: DEFAULT_RULES,
    fxToInr: { USD: 83.5, EUR: 90 },
    positionLabels: labels,
  };
}
