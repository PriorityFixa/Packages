/* The database tables. The Worker creates any that are missing by itself. */
export default [
`CREATE TABLE IF NOT EXISTS sessions (
    user TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    last_in INTEGER NOT NULL
)`,
`CREATE TABLE IF NOT EXISTS registrations (
    code TEXT PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    user TEXT NOT NULL,
    phone TEXT,
    event_id TEXT NOT NULL,
    ticket_id TEXT NOT NULL,
    qty INTEGER NOT NULL,
    people INTEGER NOT NULL,
    name TEXT NOT NULL,
    total INTEGER NOT NULL,
    status TEXT NOT NULL,
    checkout_request_id TEXT UNIQUE,
    receipt TEXT,
    fail_reason TEXT,
    created_at INTEGER NOT NULL,
    confirmed_at INTEGER,
    admitted INTEGER NOT NULL DEFAULT 0,
    admitted_at INTEGER,
    ticket_message_id TEXT
)`,
`CREATE INDEX IF NOT EXISTS reg_user ON registrations (user, created_at)`,
`CREATE INDEX IF NOT EXISTS reg_event ON registrations (event_id, status, ticket_id)`,
`CREATE INDEX IF NOT EXISTS reg_ticket_message ON registrations (ticket_message_id)`,
`CREATE INDEX IF NOT EXISTS reg_status ON registrations (status, created_at)`,
`CREATE TABLE IF NOT EXISTS reminders (
    code TEXT NOT NULL,
    slot TEXT NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 1,
    claim TEXT,
    message_id TEXT,
    error TEXT,
    at INTEGER NOT NULL,
    PRIMARY KEY (code, slot)
)`,
`CREATE INDEX IF NOT EXISTS rem_claim ON reminders (claim)`,
`CREATE INDEX IF NOT EXISTS rem_message ON reminders (message_id)`,
`CREATE TABLE IF NOT EXISTS seen_messages (
    id TEXT PRIMARY KEY,
    at INTEGER NOT NULL
)`,
`CREATE TABLE IF NOT EXISTS login_attempts (
    ip TEXT NOT NULL,
    at INTEGER NOT NULL
)`,
`CREATE TABLE IF NOT EXISTS notes (
    name TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    at INTEGER NOT NULL
)`
];
