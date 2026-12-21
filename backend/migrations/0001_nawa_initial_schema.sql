-- =========================================================
-- ASFAAR NAWA BRANCH
-- Initial D1 schema - compatible with ASFAAR Worker v1.2.0
-- Apply ONLY to: asfaar-nawa-db
--
-- No users, passwords, roles, sessions, financial ledgers,
-- audit logs, or price-history tables are created.
-- =========================================================

-- ---------------------------------------------------------
-- 1. SHIPMENTS
-- Keep the exact column names used by Worker v1.2.0.
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS shipments (
    id TEXT PRIMARY KEY,
    shipment_number TEXT NOT NULL UNIQUE,
    shipment_category TEXT NOT NULL,
    shipment_type TEXT,
    country TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending_receiver'
        CHECK (
            status IN (
                'pending_receiver',
                'ready',
                'sent',
                'arrived',
                'delivery',
                'delivered',
                'cancelled'
            )
        ),
    shipment_data TEXT NOT NULL
        CHECK (json_valid(shipment_data)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shipments_created_at
    ON shipments(created_at);

CREATE INDEX IF NOT EXISTS idx_shipments_status
    ON shipments(status);

CREATE INDEX IF NOT EXISTS idx_shipments_country
    ON shipments(country);

CREATE INDEX IF NOT EXISTS idx_shipments_category
    ON shipments(shipment_category);


-- ---------------------------------------------------------
-- 2. RECEIVERS
-- The Worker expects an id column and a unique shipment_id.
-- payment_value remains TEXT, as in the existing Worker.
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS receivers (
    id TEXT PRIMARY KEY,
    shipment_id TEXT NOT NULL UNIQUE,
    country TEXT NOT NULL,
    first_name TEXT NOT NULL,
    street TEXT NOT NULL,
    mobile_number TEXT NOT NULL,
    post_code TEXT NOT NULL,
    city TEXT NOT NULL,
    email TEXT NOT NULL,
    payment_value TEXT NOT NULL DEFAULT '0'
        CHECK (CAST(payment_value AS REAL) >= 0),
    submitted_at TEXT NOT NULL,
    FOREIGN KEY (shipment_id)
        REFERENCES shipments(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_receivers_mobile
    ON receivers(mobile_number);

CREATE INDEX IF NOT EXISTS idx_receivers_submitted_at
    ON receivers(submitted_at);


-- ---------------------------------------------------------
-- 3. RECEIVER TOKENS
-- `token` stores only the SHA-256 hash, never the raw token.
-- This matches the existing Worker queries exactly.
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS receiver_tokens (
    id TEXT PRIMARY KEY,
    shipment_id TEXT NOT NULL UNIQUE,
    token TEXT NOT NULL UNIQUE,
    expires_at TEXT,
    used_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (shipment_id)
        REFERENCES shipments(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_receiver_tokens_shipment
    ON receiver_tokens(shipment_id);


-- ---------------------------------------------------------
-- 4. TRIPS
-- Kept separate from shipment records.
-- These columns follow the original ASFAAR trip structure.
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY,
    trip_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    exported_at TEXT,
    notes TEXT
);


-- ---------------------------------------------------------
-- 5. TRIP / SHIPMENT RELATION
-- A shipment can be assigned to a trip only once.
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS trip_shipments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id TEXT NOT NULL,
    shipment_id TEXT NOT NULL,
    added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (trip_id, shipment_id),

    FOREIGN KEY (trip_id)
        REFERENCES trips(id)
        ON DELETE CASCADE,

    FOREIGN KEY (shipment_id)
        REFERENCES shipments(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_trip_shipments_shipment
    ON trip_shipments(shipment_id);

CREATE INDEX IF NOT EXISTS idx_trip_shipments_trip
    ON trip_shipments(trip_id);


-- ---------------------------------------------------------
-- 6. PRICING MASTER SETTINGS
-- One fixed row (id = 1).
-- Matches DEFAULT_SETTINGS and DEFAULT_GULF_PRICING.
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS pricing_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),

    europe_base_rate REAL NOT NULL DEFAULT 7.60
        CHECK (europe_base_rate >= 0),

    food_fee REAL NOT NULL DEFAULT 35000
        CHECK (food_fee >= 0),

    eur_usd REAL
        CHECK (eur_usd IS NULL OR eur_usd > 0),

    usd_syp REAL
        CHECK (usd_syp IS NULL OR usd_syp > 0),

    gulf_oil_weight REAL NOT NULL DEFAULT 17
        CHECK (gulf_oil_weight > 0),

    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO pricing_settings (
    id,
    europe_base_rate,
    food_fee,
    eur_usd,
    usd_syp,
    gulf_oil_weight
)
VALUES (1, 7.60, 35000, NULL, NULL, 17);


-- ---------------------------------------------------------
-- 7. SYRIA SHIPPING RATES
-- Both payment-location prices are required by the UI:
-- europe = amount paid in Europe
-- syria  = amount paid in Syria
-- Starts empty, as DEFAULT_SETTINGS.syriaRates is empty.
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS pricing_syria_rates (
    id TEXT PRIMARY KEY,
    country TEXT NOT NULL UNIQUE,

    europe_rate REAL NOT NULL
        CHECK (europe_rate >= 0),

    syria_rate REAL NOT NULL
        CHECK (syria_rate > 0),

    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);


-- ---------------------------------------------------------
-- 8. EUROPE WEIGHT TIERS
-- The min/max/extra fields map to the JS:
-- { min, max, extra }
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS pricing_europe_tiers (
    id TEXT PRIMARY KEY,
    country TEXT NOT NULL,

    min_weight REAL NOT NULL
        CHECK (min_weight > 0),

    max_weight REAL,

    extra_price REAL NOT NULL
        CHECK (extra_price >= 0),

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CHECK (
        max_weight IS NULL
        OR max_weight >= min_weight
    )
);

CREATE INDEX IF NOT EXISTS idx_europe_tiers_country_weight
    ON pricing_europe_tiers(country, min_weight);


-- Default tiers copied from the current frontend defaults.
INSERT OR IGNORE INTO pricing_europe_tiers
    (id, country, min_weight, max_weight, extra_price)
VALUES
    ('eu-no-1', 'النرويج', 1, 5, 38),
    ('eu-no-2', 'النرويج', 5.01, 10, 48),
    ('eu-no-3', 'النرويج', 10.01, NULL, 69),

    ('eu-ch-1', 'سويسرا', 1, 5, 38),
    ('eu-ch-2', 'سويسرا', 5.01, 10, 48),
    ('eu-ch-3', 'سويسرا', 10.01, NULL, 69),

    ('eu-cy-1', 'قبرص', 1, 5, 33),
    ('eu-cy-2', 'قبرص', 5.01, 10, 44),
    ('eu-cy-3', 'قبرص', 10.01, NULL, 73),

    ('eu-mt-1', 'مالطا', 1, 5, 33),
    ('eu-mt-2', 'مالطا', 5.01, 10, 44),
    ('eu-mt-3', 'مالطا', 10.01, NULL, 73),

    ('eu-uk-1', 'بريطانيا', 1, 5, 31),
    ('eu-uk-2', 'بريطانيا', 5.01, 10, 39),
    ('eu-uk-3', 'بريطانيا', 10.01, NULL, 48),

    ('eu-au-1', 'أستراليا', 1, 5, 72),
    ('eu-au-2', 'أستراليا', 5.01, 10, 128),
    ('eu-au-3', 'أستراليا', 10.01, NULL, 240);


-- ---------------------------------------------------------
-- 9. GULF PRICES
-- Empty optional prices (null in JS) are not inserted.
-- USD is used except soap, which is priced in AED.
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS pricing_gulf_rates (
    id TEXT PRIMARY KEY,

    category TEXT NOT NULL
        CHECK (
            category IN (
                'oil',
                'food',
                'clothes',
                'soap',
                'honey',
                'ghee'
            )
        ),

    country TEXT NOT NULL,

    price REAL NOT NULL
        CHECK (price > 0),

    currency TEXT NOT NULL
        CHECK (currency IN ('USD', 'AED')),

    unit TEXT NOT NULL,

    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE (category, country)
);

CREATE INDEX IF NOT EXISTS idx_gulf_rates_category
    ON pricing_gulf_rates(category);

CREATE INDEX IF NOT EXISTS idx_gulf_rates_country
    ON pricing_gulf_rates(country);


-- Oil: 25 USD except Qatar: 35 USD.
INSERT OR IGNORE INTO pricing_gulf_rates
    (id, category, country, price, currency, unit)
VALUES
    ('gulf-oil-uae', 'oil', 'الإمارات', 25, 'USD', 'تنكة'),
    ('gulf-oil-kw',  'oil', 'الكويت',   25, 'USD', 'تنكة'),
    ('gulf-oil-sa',  'oil', 'السعودية', 25, 'USD', 'تنكة'),
    ('gulf-oil-qa',  'oil', 'قطر',      35, 'USD', 'تنكة'),

-- Food.
    ('gulf-food-uae', 'food', 'الإمارات', 2, 'USD', 'كغ'),
    ('gulf-food-kw',  'food', 'الكويت',   2, 'USD', 'كغ'),
    ('gulf-food-sa',  'food', 'السعودية', 3, 'USD', 'كغ'),
    ('gulf-food-qa',  'food', 'قطر',      6, 'USD', 'كغ'),

-- Clothes. Qatar is intentionally omitted because its JS default is null.
    ('gulf-clothes-uae', 'clothes', 'الإمارات', 3.5, 'USD', 'كغ'),
    ('gulf-clothes-kw',  'clothes', 'الكويت',   3.5, 'USD', 'كغ'),
    ('gulf-clothes-sa',  'clothes', 'السعودية', 3.5, 'USD', 'كغ'),

-- Soap. Only the UAE has a default price; currency is AED.
    ('gulf-soap-uae', 'soap', 'الإمارات', 12, 'AED', 'قطعة'),

-- Honey.
    ('gulf-honey-uae', 'honey', 'الإمارات', 2.75, 'USD', 'كغ'),
    ('gulf-honey-kw',  'honey', 'الكويت',   2.75, 'USD', 'كغ'),
    ('gulf-honey-sa',  'honey', 'السعودية', 3, 'USD', 'كغ'),
    ('gulf-honey-qa',  'honey', 'قطر',      6, 'USD', 'كغ'),

-- Ghee.
    ('gulf-ghee-uae', 'ghee', 'الإمارات', 2.75, 'USD', 'كغ'),
    ('gulf-ghee-kw',  'ghee', 'الكويت',   2.75, 'USD', 'كغ'),
    ('gulf-ghee-sa',  'ghee', 'السعودية', 3, 'USD', 'كغ'),
    ('gulf-ghee-qa',  'ghee', 'قطر',      6, 'USD', 'كغ');


-- ---------------------------------------------------------
-- 10. PROFIT SHARE SETTINGS
-- No default percentages are inserted.
-- Values are basis points: 10000 = 100%.
-- The API must validate that all three values sum to 10000.
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS profit_share_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),

    branch_share_bp INTEGER NOT NULL
        CHECK (branch_share_bp BETWEEN 0 AND 10000),

    developer_share_bp INTEGER NOT NULL
        CHECK (developer_share_bp BETWEEN 0 AND 10000),

    owner_share_bp INTEGER NOT NULL
        CHECK (owner_share_bp BETWEEN 0 AND 10000),

    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CHECK (
        branch_share_bp
        + developer_share_bp
        + owner_share_bp = 10000
    )
);

-- Intentionally no INSERT here:
-- the percentages remain unconfigured until entered in the admin page.
