-- DoA requests: per-request approval steps and the ticket columns that go with them. Additive: existing rows are untouched
-- (every existing ticket is flow_version 1 and keeps following today's route).
ALTER TYPE "TicketStatus" ADD VALUE IF NOT EXISTS 'PENDING_DOA_APPROVAL';
ALTER TYPE "TicketStatus" ADD VALUE IF NOT EXISTS 'RETURNED_FOR_DETAILS';

ALTER TABLE tickets ADD COLUMN IF NOT EXISTS flow_version SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS expense_head TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS budget_type TEXT CHECK (budget_type IN ('BUDGETED', 'UNBUDGETED'));
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS legal_documents BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS amount_inr NUMERIC(16,2);
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS largest_item_inr NUMERIC(16,2);
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS doa_snapshot JSONB;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS returned_step_key TEXT;

CREATE TABLE IF NOT EXISTS ticket_approval_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  seq INT NOT NULL,
  step_key TEXT NOT NULL,
  role TEXT NOT NULL,
  position_code TEXT NOT NULL,
  label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('APPROVAL', 'BOARD_WAIT')),
  step_group TEXT,
  state TEXT NOT NULL CHECK (state IN ('WAITING', 'ACTIVE', 'APPROVED', 'SKIPPED', 'COVERED', 'REJECTED', 'RETURNED')),
  assignee_ids UUID[] NOT NULL DEFAULT '{}',
  covered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  acted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  acted_at TIMESTAMPTZ,
  remarks TEXT,
  UNIQUE (ticket_id, step_key)
);
CREATE INDEX IF NOT EXISTS ticket_approval_steps_active ON ticket_approval_steps USING GIN (assignee_ids) WHERE state = 'ACTIVE';

-- Set when an administrator hands a step to someone else; holder changes leave such a step alone.
ALTER TABLE ticket_approval_steps ADD COLUMN IF NOT EXISTS reassigned_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- Away dates: while a position's main holder is away, their alternate is told about waiting requests.
CREATE TABLE IF NOT EXISTS doa_absences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_date DATE NOT NULL,
  to_date DATE NOT NULL CHECK (to_date >= from_date),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- When the alternates were told that this absence had started.
ALTER TABLE doa_absences ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;

-- Who besides Super Admins may open Insights (reports).
ALTER TABLE users ADD COLUMN IF NOT EXISTS insights_access BOOLEAN NOT NULL DEFAULT false;

-- A submitted request is never deleted; it is withdrawn, with a reason.
ALTER TYPE "TicketStatus" ADD VALUE IF NOT EXISTS 'WITHDRAWN';

-- What Procurement ordered, recorded at "Order placed". The amount is in the request's own currency.
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS order_supplier TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS order_number TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS order_date DATE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS order_expected_date DATE;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS order_amount NUMERIC(16,2);
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS order_recorded_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- When whoever the request is waiting on was last reminded.
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ;

-- Who changed an approver, a limit, an expense-head switch or an exchange rate, and from what to what.
CREATE TABLE IF NOT EXISTS settings_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT
);

-- The request as it was when it was sent back, so the next approvers can be shown what the requester changed.
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS returned_snapshot JSONB;

-- Read-only access to every submitted request, for auditors.
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'AUDITOR';
