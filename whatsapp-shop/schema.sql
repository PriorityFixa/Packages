-- WhatsApp Shop database (Cloudflare D1). Run once: npm run db:init
CREATE TABLE IF NOT EXISTS sessions (
    user TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
    ref TEXT PRIMARY KEY,               -- also the event ticket code
    user TEXT NOT NULL,                 -- WhatsApp number that ordered
    phone TEXT,                         -- M-Pesa number that paid
    kind TEXT NOT NULL,                 -- 'shop' or 'event'
    event_id TEXT,
    ticket_id TEXT,
    qty INTEGER NOT NULL DEFAULT 1,
    attendee TEXT,
    items TEXT,                         -- JSON list for shop orders
    summary TEXT NOT NULL,
    total INTEGER NOT NULL,
    status TEXT NOT NULL,               -- PENDING, PAID, FAILED
    checkout_request_id TEXT UNIQUE,
    receipt TEXT,
    paid_amount INTEGER,
    fail_reason TEXT,
    created_at TEXT NOT NULL,
    paid_at TEXT
);
CREATE INDEX IF NOT EXISTS orders_user ON orders (user, created_at);
CREATE INDEX IF NOT EXISTS orders_seats ON orders (event_id, ticket_id, status);
CREATE INDEX IF NOT EXISTS orders_status ON orders (status, created_at);

-- WhatsApp can deliver the same message twice; this remembers what was handled.
CREATE TABLE IF NOT EXISTS seen_messages (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL
);

-- Wrong admin tokens, so guessing can be stopped.
CREATE TABLE IF NOT EXISTS login_attempts (
    ip TEXT NOT NULL,
    at TEXT NOT NULL
);
