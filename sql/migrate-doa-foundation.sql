-- DoA (Delegation of Authority) settings tables. Additive only: nothing here changes an existing table.
-- Safe to run more than once. See docs/DOA-PLAN.md.

-- The rupee limits (₹2L, ₹5L, ₹10L, ₹50L, ₹1 Cr). Rules refer to them by key, so a limit is changed in one place.
CREATE TABLE IF NOT EXISTS doa_thresholds (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  amount_inr NUMERIC(16,2) NOT NULL CHECK (amount_inr > 0),
  sort_order INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Approver positions (CEO, CTO, Head Innovation, ...). Each is pointed at a person in doa_position_holders.
CREATE TABLE IF NOT EXISTS doa_positions (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0
);

-- Who holds a position. Alternates cover absence. scope_kind/scope_value are for per-BU / per-function holders (used later).
CREATE TABLE IF NOT EXISTS doa_position_holders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  position_code TEXT NOT NULL REFERENCES doa_positions(code) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_alternate BOOLEAN NOT NULL DEFAULT false,
  scope_kind TEXT,
  scope_value TEXT,
  away_from DATE,
  away_to DATE,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_doa_position_holders_position ON doa_position_holders(position_code);

-- The expense heads and their on/off switches.
CREATE TABLE IF NOT EXISTS doa_expense_heads (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  spend_type TEXT NOT NULL DEFAULT 'CAPEX',
  legacy_l1_enabled BOOLEAN NOT NULL DEFAULT false,
  legacy_cdo_enabled BOOLEAN NOT NULL DEFAULT false,
  procurement_head_review BOOLEAN NOT NULL DEFAULT false,
  requires_dept_cxo BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0
);

-- One row per line of the DoA table. A request matches a row when its amount is above above_threshold and at most up_to_threshold.
CREATE TABLE IF NOT EXISTS doa_rules (
  id TEXT PRIMARY KEY,
  expense_head TEXT NOT NULL REFERENCES doa_expense_heads(code) ON DELETE CASCADE,
  spend_type TEXT NOT NULL DEFAULT 'CAPEX',
  budget TEXT NOT NULL CHECK (budget IN ('BUDGETED', 'UNBUDGETED', 'ANY')),
  above_threshold TEXT REFERENCES doa_thresholds(key),
  up_to_threshold TEXT REFERENCES doa_thresholds(key),
  recommender TEXT NOT NULL REFERENCES doa_positions(code),
  approval1 TEXT REFERENCES doa_positions(code),
  final_level TEXT NOT NULL CHECK (final_level IN ('CFO', 'CEO', 'BOARD')),
  deck_ref TEXT,
  note TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_doa_rules_head ON doa_rules(expense_head);

-- USD / EUR to INR, maintained by Finance. The rate used is locked on each request when it is submitted.
CREATE TABLE IF NOT EXISTS doa_fx_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'EUR')),
  rate_to_inr NUMERIC(14,6) NOT NULL CHECK (rate_to_inr > 0),
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  source TEXT,
  entered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
