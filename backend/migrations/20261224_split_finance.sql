-- ASFAAR NAWA: فصل المحاسبة بين الدفع المكتبي وCOD
-- Migration additive فقط: لا تحذف ولا تعدّل أي جدول أو سجل سابق.

CREATE TABLE IF NOT EXISTS monthly_financial_cycle_segment_settings (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES monthly_financial_cycles(id) ON DELETE CASCADE,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('office', 'cod')),
    general_expenses_eur REAL NOT NULL DEFAULT 0 CHECK (general_expenses_eur >= 0),
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    UNIQUE (cycle_id, payment_method)
);

CREATE TABLE IF NOT EXISTS monthly_financial_cycle_segment_summaries (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES monthly_financial_cycles(id) ON DELETE CASCADE,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('office', 'cod')),
    shipment_count INTEGER NOT NULL DEFAULT 0,
    sales_total_eur REAL NOT NULL DEFAULT 0,
    collected_total_eur REAL NOT NULL DEFAULT 0,
    outstanding_total_eur REAL NOT NULL DEFAULT 0,
    capital_total_eur REAL NOT NULL DEFAULT 0,
    shipment_expenses_eur REAL NOT NULL DEFAULT 0,
    general_expenses_eur REAL NOT NULL DEFAULT 0,
    expenses_total_eur REAL NOT NULL DEFAULT 0,
    net_profit_eur REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE (cycle_id, payment_method)
);

CREATE TABLE IF NOT EXISTS monthly_financial_cycle_segment_shipments (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES monthly_financial_cycles(id) ON DELETE CASCADE,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('office', 'cod')),
    shipment_id TEXT NOT NULL,
    shipment_number TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    sales_total_eur REAL NOT NULL DEFAULT 0,
    collected_total_eur REAL NOT NULL DEFAULT 0,
    outstanding_total_eur REAL NOT NULL DEFAULT 0,
    capital_eur REAL NOT NULL DEFAULT 0,
    expenses_eur REAL NOT NULL DEFAULT 0,
    net_profit_eur REAL NOT NULL DEFAULT 0,
    cancelled INTEGER NOT NULL DEFAULT 0,
    expected_cod_eur REAL NOT NULL DEFAULT 0,
    collection_status TEXT NOT NULL DEFAULT 'pending' CHECK (collection_status IN ('pending', 'collected')),
    collected_at TEXT,
    settlement_month TEXT,
    transfer_status TEXT NOT NULL DEFAULT 'pending' CHECK (transfer_status IN ('pending', 'transferred')),
    transferred_amount_eur REAL NOT NULL DEFAULT 0,
    transferred_at TEXT,
    UNIQUE (cycle_id, shipment_id)
);

CREATE TABLE IF NOT EXISTS monthly_financial_cycle_segment_shares (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES monthly_financial_cycles(id) ON DELETE CASCADE,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('office', 'cod')),
    beneficiary TEXT NOT NULL CHECK (beneficiary IN ('branch', 'developer', 'owner')),
    share_bp INTEGER NOT NULL,
    amount_eur REAL NOT NULL DEFAULT 0,
    UNIQUE (cycle_id, payment_method, beneficiary)
);

-- قيد واحد لكل شحنة COD: يمنع تكرار تسجيل التحصيل أو التحويل.
-- تحديث حالة التحصيل لاحقاً لا يغيّر لقطة الدورة المالية المغلقة.
CREATE TABLE IF NOT EXISTS nawa_cod_settlements (
    shipment_id TEXT PRIMARY KEY REFERENCES shipments(id) ON DELETE CASCADE,
    collected_amount_eur REAL NOT NULL DEFAULT 0 CHECK (collected_amount_eur >= 0),
    collection_status TEXT NOT NULL DEFAULT 'pending' CHECK (collection_status IN ('pending', 'collected')),
    collected_at TEXT,
    settlement_month TEXT,
    transfer_status TEXT NOT NULL DEFAULT 'pending' CHECK (transfer_status IN ('pending', 'transferred')),
    transferred_amount_eur REAL NOT NULL DEFAULT 0 CHECK (transferred_amount_eur >= 0),
    transferred_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nawa_cod_settlements_month
    ON nawa_cod_settlements (settlement_month, collection_status);

CREATE INDEX IF NOT EXISTS idx_monthly_financial_cycle_segment_shipments
    ON monthly_financial_cycle_segment_shipments (cycle_id, payment_method);
