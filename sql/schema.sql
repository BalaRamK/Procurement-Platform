-- Procurement Platform — PostgreSQL schema (matches former Prisma schema)
-- Run: npm run db:init (or psql $DATABASE_URL -f sql/schema.sql)

-- Enums (idempotent: skip if exists)
DO $$ BEGIN
  CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN', 'REQUESTER', 'VERTICAL_OWNER', 'FUNCTIONAL_HEAD', 'L1_APPROVER', 'FINANCE_APPROVER', 'CFO', 'CDO', 'PRODUCTION');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "TeamName" AS ENUM ('INNOVATION', 'ENGINEERING', 'SALES', 'DEPLOYMENT', 'ADVANCED_PROCUREMENT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "TicketStatus" AS ENUM ('DRAFT', 'PENDING_L1_APPROVAL', 'PENDING_FH_APPROVAL', 'PENDING_FINANCE_APPROVAL', 'PENDING_CFO_APPROVAL', 'PENDING_CDO_APPROVAL', 'ASSIGNED_TO_PRODUCTION', 'ORDER_PLACED', 'DELIVERED_TO_REQUESTER', 'CONFIRMED_BY_REQUESTER', 'CLOSED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "CostCurrency" AS ENUM ('USD', 'INR', 'EUR');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "Priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Users (one row per email+profile; same email can have multiple profiles, e.g. Admin vs Requester)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  profile_name TEXT NOT NULL DEFAULT 'Default',
  name TEXT,
  azure_id TEXT,
  roles "UserRole"[] NOT NULL DEFAULT ARRAY['REQUESTER']::"UserRole"[],
  team "TeamName",
  status BOOLEAN NOT NULL DEFAULT true,
  production_status_access BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(email, profile_name)
);
-- For databases created before the Production Status dashboard (the app also adds this on first use):
ALTER TABLE users ADD COLUMN IF NOT EXISTS production_status_access BOOLEAN NOT NULL DEFAULT false;

-- Tickets
CREATE TABLE IF NOT EXISTS tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id TEXT UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  requester_name TEXT NOT NULL,
  department TEXT NOT NULL,
  component_description TEXT,
  item_name TEXT,
  brand_name_company TEXT,
  preferred_supplier TEXT,
  country_of_origin TEXT,
  bom_id TEXT,
  product_id TEXT,
  project_customer TEXT,
  need_by_date DATE,
  charge_code TEXT,
  cost_currency "CostCurrency",
  estimated_cost DECIMAL(12,2),
  rate DECIMAL(12,2),
  unit TEXT,
  estimated_po_date DATE,
  place_of_delivery TEXT,
  quantity INT,
  deal_name TEXT,
  team_name "TeamName" NOT NULL,
  priority "Priority" NOT NULL DEFAULT 'MEDIUM',
  status "TicketStatus" NOT NULL DEFAULT 'DRAFT',
  rejection_remarks TEXT,
  requester_id UUID NOT NULL REFERENCES users(id),
  l1_manager_id UUID REFERENCES users(id) ON DELETE SET NULL,
  rejected_by_name TEXT,
  rejected_by_email TEXT,
  rejected_at TIMESTAMPTZ,
  rejected_stage TEXT,
  urgent_reminder_due_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,
  auto_closed_at TIMESTAMPTZ,
  alternate_quote_state TEXT CHECK (alternate_quote_state IN ('REQUESTED', 'SUBMITTED')),
  alternate_quote_requested_at TIMESTAMPTZ,
  alternate_quote_requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  alternate_quote_submitted_at TIMESTAMPTZ,
  alternate_quote_submitted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  alternate_quote_remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tickets_requester_id ON tickets(requester_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_request_id ON tickets(request_id);
CREATE INDEX IF NOT EXISTS idx_tickets_l1_manager_id ON tickets(l1_manager_id);
CREATE INDEX IF NOT EXISTS idx_tickets_urgent_reminder_due
  ON tickets(urgent_reminder_due_at)
  WHERE priority = 'URGENT' AND urgent_reminder_due_at IS NOT NULL;

-- Line items for bulk item requests (one row per item)
CREATE TABLE IF NOT EXISTS ticket_line_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  sort_order INT NOT NULL DEFAULT 0,
  component_name TEXT,
  bom_id TEXT,
  cost_per_item DECIMAL(12,2),
  quantity INT NOT NULL DEFAULT 1,
  item_description TEXT,
  manufacturer TEXT,
  preferred_supplier TEXT,
  country_of_origin TEXT,
  extra_spares TEXT,
  remarks TEXT,
  zoho_available BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_line_items_ticket_id ON ticket_line_items(ticket_id);

CREATE TABLE IF NOT EXISTS ticket_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mime_type TEXT,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_attachments_ticket_id ON ticket_attachments(ticket_id);

-- Approval logs
CREATE TABLE IF NOT EXISTS approval_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_approval_logs_ticket_id ON approval_logs(ticket_id);

-- Comments
CREATE TABLE IF NOT EXISTS comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_comments_ticket_id ON comments(ticket_id);

-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  recipient TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload TEXT
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient);

-- Request options (project/customer names and charge codes for New request dropdowns; managed by super admin)
CREATE TABLE IF NOT EXISTS project_customer_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS charge_code_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  team_name "TeamName" NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(code, team_name)
);

CREATE INDEX IF NOT EXISTS idx_charge_code_options_team ON charge_code_options(team_name);

-- Zoho Books items cache (synced by script/cron for fast lookup)
CREATE TABLE IF NOT EXISTS zoho_books_items (
  id TEXT PRIMARY KEY,
  name TEXT,
  sku TEXT,
  rate DECIMAL(12,2),
  unit TEXT,
  description TEXT,
  purchase_rate DECIMAL(12,2),
  purchase_description TEXT,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_zoho_books_items_sku ON zoho_books_items(sku);
CREATE INDEX IF NOT EXISTS idx_zoho_books_items_name ON zoho_books_items(name);

-- Production Status workbook sync (rows stored as JSON by column header; see src/lib/production-status-sync.ts)
CREATE TABLE IF NOT EXISTS production_status_rows (
  sheet_name TEXT NOT NULL,
  row_number INTEGER NOT NULL,
  data JSONB NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (sheet_name, row_number)
);

CREATE TABLE IF NOT EXISTS production_status_sync (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_attempt_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  last_status TEXT,
  last_error TEXT,
  row_count INTEGER,
  sheet_name TEXT,
  source_modified_at TIMESTAMPTZ
);

-- Connected Microsoft account for the Production Status sync (refresh token stored encrypted)
CREATE TABLE IF NOT EXISTS production_status_auth (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  refresh_token_enc TEXT NOT NULL,
  account_name TEXT,
  connected_by TEXT,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  refreshed_at TIMESTAMPTZ
);

-- App settings (key-value store for admin-configurable values)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Email templates
CREATE TABLE IF NOT EXISTS email_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  trigger TEXT NOT NULL,
  subject_template VARCHAR(500) NOT NULL,
  body_template TEXT NOT NULL,
  timeline TEXT NOT NULL DEFAULT 'immediate',
  delay_minutes INT,
  extra_recipients TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Migrate existing tables
ALTER TABLE email_templates ADD COLUMN IF NOT EXISTS extra_recipients TEXT;

-- Trigger to keep updated_at in sync (optional)
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_updated_at ON users;
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();
DROP TRIGGER IF EXISTS tickets_updated_at ON tickets;
CREATE TRIGGER tickets_updated_at BEFORE UPDATE ON tickets
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();
DROP TRIGGER IF EXISTS email_templates_updated_at ON email_templates;
CREATE TRIGGER email_templates_updated_at BEFORE UPDATE ON email_templates
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

-- DoA (Delegation of Authority) settings: see sql/migrate-doa-foundation.sql and docs/DOA-PLAN.md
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
