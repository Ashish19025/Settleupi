-- SettleUPI initial schema. Amounts are integer paise; timestamps are timestamptz.

CREATE TABLE settleupi_payments (
  -- COLLATE "C" so ORDER BY / cursor comparisons on id match plain string ordering in JS.
  id               TEXT COLLATE "C" PRIMARY KEY,
  slug             TEXT        NOT NULL UNIQUE,
  reference        TEXT        NOT NULL UNIQUE,
  amount_paise     BIGINT      NOT NULL CONSTRAINT settleupi_payments_amount_positive CHECK (amount_paise > 0),
  currency         TEXT        NOT NULL DEFAULT 'INR' CONSTRAINT settleupi_payments_currency CHECK (currency = 'INR'),
  payee_vpa        TEXT        NOT NULL,
  payee_name       TEXT        NOT NULL,
  note             TEXT,
  customer_name    TEXT,
  customer_contact TEXT,
  status           TEXT        NOT NULL
    CONSTRAINT settleupi_payments_status CHECK (
      status IN ('created', 'submitted', 'approved', 'rejected', 'cancelled', 'expired')
    ),
  utr              TEXT CONSTRAINT settleupi_payments_utr_format CHECK (utr IS NULL OR utr ~ '^[0-9]{12}$'),
  payer_name       TEXT,
  reject_reason    TEXT,
  submitted_at     TIMESTAMPTZ,
  decided_at       TIMESTAMPTZ,
  decided_by       TEXT,
  expires_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL,
  metadata         JSONB       NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX settleupi_payments_created_idx ON settleupi_payments (created_at DESC, id DESC);
CREATE INDEX settleupi_payments_status_idx ON settleupi_payments (status);
-- Expiry sweeper only ever looks at unpaid links that have a deadline.
CREATE INDEX settleupi_payments_expiry_idx ON settleupi_payments (expires_at)
  WHERE status = 'created' AND expires_at IS NOT NULL;
-- One UTR can back only one live payment. Rejected/cancelled payments release it, so a payer
-- who typed a wrong number can try again on a fresh link. Enforced here, not in app code,
-- so two concurrent requests cannot both win.
CREATE UNIQUE INDEX settleupi_payments_utr_active ON settleupi_payments (utr)
  WHERE status IN ('submitted', 'approved');

CREATE TABLE settleupi_payment_events (
  seq        BIGINT GENERATED ALWAYS AS IDENTITY,
  id         TEXT        NOT NULL PRIMARY KEY,
  payment_id TEXT        NOT NULL REFERENCES settleupi_payments (id) ON DELETE CASCADE,
  type       TEXT        NOT NULL,
  actor      TEXT        NOT NULL,
  data       JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX settleupi_payment_events_payment_idx ON settleupi_payment_events (payment_id, seq);
