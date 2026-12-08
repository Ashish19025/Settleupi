-- Merchant settings the dashboard can edit at runtime (payee UPI ID, default expiry...).
-- Key/value so new settings never need a schema change. Only key 'merchant' is used today.
CREATE TABLE settleupi_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB       NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
