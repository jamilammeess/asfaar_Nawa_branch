-- ASFAAR NAWA: monthly financial cycles
-- Apply ONLY to asfaar-nawa-db. Amounts are normalized to EUR.

CREATE TABLE IF NOT EXISTS shipment_financials (
    shipment_id TEXT PRIMARY KEY,
    capital_eur REAL NOT NULL DEFAULT 0 CHECK (capital_eur >= 0),
    expenses_eur REAL NOT NULL DEFAULT 0 CHECK (expenses_eur >= 0),
    notes TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS monthly_financial_cycles (
    id TEXT PRIMARY KEY,
    period_month TEXT NOT NULL UNIQUE,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','closed')),
    general_expenses_eur REAL NOT NULL DEFAULT 0 CHECK (general_expenses_eur >= 0),
    notes TEXT,
    sales_total_eur REAL NOT NULL DEFAULT 0,
    collected_total_eur REAL NOT NULL DEFAULT 0,
    outstanding_total_eur REAL NOT NULL DEFAULT 0,
    capital_total_eur REAL NOT NULL DEFAULT 0,
    expenses_total_eur REAL NOT NULL DEFAULT 0,
    net_profit_eur REAL NOT NULL DEFAULT 0,
    closed_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (period_end >= substr(period_start, 1, 10))
);
CREATE INDEX IF NOT EXISTS idx_monthly_financial_cycles_period
    ON monthly_financial_cycles(period_month);

CREATE TABLE IF NOT EXISTS monthly_financial_cycle_shares (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL,
    beneficiary TEXT NOT NULL CHECK (beneficiary IN ('branch','developer','owner')),
    share_bp INTEGER NOT NULL CHECK (share_bp BETWEEN 0 AND 10000),
    amount_eur REAL NOT NULL,
    FOREIGN KEY (cycle_id) REFERENCES monthly_financial_cycles(id) ON DELETE CASCADE,
    UNIQUE (cycle_id, beneficiary)
);
CREATE INDEX IF NOT EXISTS idx_monthly_financial_cycle_shares_cycle
    ON monthly_financial_cycle_shares(cycle_id);


-- Immutable shipment-level snapshot captured when a monthly cycle is closed.
-- Deliberately no FK to shipments: later shipment edits/deletion must not rewrite a closed report.
CREATE TABLE IF NOT EXISTS monthly_financial_cycle_shipments (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL,
    shipment_id TEXT NOT NULL,
    shipment_number TEXT NOT NULL,
    country TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sales_total_eur REAL NOT NULL DEFAULT 0,
    collected_total_eur REAL NOT NULL DEFAULT 0,
    outstanding_total_eur REAL NOT NULL DEFAULT 0,
    capital_eur REAL NOT NULL DEFAULT 0,
    expenses_eur REAL NOT NULL DEFAULT 0,
    net_profit_eur REAL NOT NULL DEFAULT 0,
    cancelled INTEGER NOT NULL DEFAULT 0 CHECK (cancelled IN (0,1)),
    FOREIGN KEY (cycle_id) REFERENCES monthly_financial_cycles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_monthly_financial_cycle_shipments_cycle
    ON monthly_financial_cycle_shipments(cycle_id);
