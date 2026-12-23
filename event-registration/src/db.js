import schema from "./schema.js";

/* Everything saved, in Cloudflare D1 (SQLite). Table layout: schema.js. Times are milliseconds. */

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";   // 32 letters, without 0/O and 1/I
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const newCode = () => [...random(8)].map(b => ALPHABET[b & 31]).join("");
const newToken = () => [...random(16)].map(b => b.toString(16).padStart(2, "0")).join("");

function toReg(r) {
    return r && {
        code: r.code, token: r.token, user: r.user, phone: r.phone, eventId: r.event_id, ticketId: r.ticket_id,
        qty: r.qty, people: r.people, name: r.name, total: r.total, status: r.status, checkoutRequestId: r.checkout_request_id,
        receipt: r.receipt, createdAt: r.created_at, confirmedAt: r.confirmed_at,
        admitted: r.admitted, admittedAt: r.admitted_at, lastIn: r.last_in || 0
    };
}

const ready = new WeakSet();
// Creates missing tables, once each time Cloudflare starts a copy of the Worker.
export async function prepareDb(d1) {
    if (ready.has(d1)) return;
    await d1.batch(schema.map(sql => d1.prepare(sql)));
    ready.add(d1);
}

export function createDb(d1, now = Date.now) {
    const run = (sql, ...args) => d1.prepare(sql).bind(...args).run();
    const first = (sql, ...args) => d1.prepare(sql).bind(...args).first();
    const all = async (sql, ...args) => (await d1.prepare(sql).bind(...args).all()).results;

    return {
        async getSession(user) {
            const row = await first("SELECT data FROM sessions WHERE user = ?", user);
            return { step: "idle", pending: null, ...(row ? JSON.parse(row.data) : {}) };
        },
        saveSession: (user, s) => run(
            "INSERT INTO sessions (user, data, last_in) VALUES (?, ?, ?) " +
            "ON CONFLICT(user) DO UPDATE SET data = excluded.data, last_in = excluded.last_in", user, JSON.stringify(s), now()),

        // Saves the registration only if enough places are left. The check and the insert are one
        // statement, so two people can't both take the last place. Returns null when full.
        async register(r, places) {
            const code = newCode();
            const res = await run(
                "INSERT INTO registrations (code, token, user, phone, event_id, ticket_id, qty, name, total, status, created_at, people) " +
                "SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'PENDING', ?10, ?12 WHERE ?7 + (SELECT COALESCE(SUM(qty), 0) FROM registrations " +
                "WHERE event_id = ?5 AND ticket_id = ?6 AND status IN ('CONFIRMED', 'PENDING')) <= ?11",
                code, newToken(), r.user, r.phone ?? null, r.eventId, r.ticketId, r.qty, r.name, r.total, now(), places, r.people);
            return res.meta.changes === 1 ? this.byCode(code) : null;
        },
        async taken(eventId) {
            const rows = await all("SELECT ticket_id, SUM(qty) AS n FROM registrations WHERE event_id = ? " +
                "AND status IN ('CONFIRMED', 'PENDING') GROUP BY ticket_id", eventId);
            return Object.fromEntries(rows.map(r => [r.ticket_id, Number(r.n)]));
        },

        byCode: async (code) => toReg(await first("SELECT * FROM registrations WHERE code = ?", code)),
        byToken: async (token) => toReg(await first("SELECT * FROM registrations WHERE token = ?", token)),
        byCheckoutId: async (id) => toReg(await first("SELECT * FROM registrations WHERE checkout_request_id = ?", id)),
        ticketsOf: async (user) => (await all(
            "SELECT * FROM registrations WHERE user = ? AND status = 'CONFIRMED' ORDER BY created_at DESC LIMIT 20", user)).map(toReg),
        attendees: async (eventId) => (await all(
            "SELECT * FROM registrations WHERE event_id = ? AND status = 'CONFIRMED' ORDER BY name COLLATE NOCASE", eventId)).map(toReg),

        setCheckoutId: (code, id) => run("UPDATE registrations SET checkout_request_id = ? WHERE code = ?", id, code),
        setTicketMessage: (code, id) => run("UPDATE registrations SET ticket_message_id = ? WHERE code = ?", id ?? null, code),
        byTicketMessage: async (id) => toReg(await first("SELECT * FROM registrations WHERE ticket_message_id = ?", id)),
        saveReceipt: (code, receipt) => run("UPDATE registrations SET receipt = ? WHERE code = ? AND receipt IS NULL", receipt, code),

        // True only for the one call that confirms it. A FAILED one can still be confirmed: Safaricom
        // sometimes reports a payment after we stopped waiting, and that person has paid.
        async confirm(code, receipt) {
            const r = await run("UPDATE registrations SET status = 'CONFIRMED', receipt = COALESCE(?, receipt), confirmed_at = ? " +
                "WHERE code = ? AND status IN ('PENDING', 'FAILED')", receipt ?? null, now(), code);
            return r.meta.changes === 1;
        },
        async fail(code, reason) {
            const r = await run("UPDATE registrations SET status = 'FAILED', fail_reason = ? WHERE code = ? AND status = 'PENDING'",
                String(reason || "").slice(0, 300), code);
            return r.meta.changes === 1;
        },
        unansweredPayments: async (olderThan, limit) => (await all(
            "SELECT * FROM registrations WHERE status = 'PENDING' AND checkout_request_id IS NOT NULL AND created_at < ? " +
            "ORDER BY created_at LIMIT ?", now() - olderThan, limit)).map(toReg),

        // Lets in n people. False if that is more than the ticket still allows.
        async admit(token, n) {
            const r = await run("UPDATE registrations SET admitted = admitted + ?1, admitted_at = ?2 " +
                "WHERE token = ?3 AND status = 'CONFIRMED' AND admitted + ?1 <= people", n, now(), token);
            return r.meta.changes === 1;
        },

        /* Picks up to `limit` people who still need this reminder and marks them as being sent, in one
           statement, so overlapping runs never pick the same person. Left out: anyone who registered after
           the reminder was due (they just got their ticket). Failed ones are tried again, 3 times in all. */
        async claimReminders(eventId, slot, due, limit) {
            const claim = newToken();
            const t = now();
            const res = await run(
                "INSERT INTO reminders (code, slot, status, attempts, claim, at) " +
                "SELECT r.code, ?1, 'SENDING', 1, ?2, ?3 FROM registrations r LEFT JOIN reminders m ON m.code = r.code AND m.slot = ?1 " +
                "WHERE r.event_id = ?4 AND r.status = 'CONFIRMED' AND r.confirmed_at < ?5 AND r.admitted = 0 " +
                "AND (m.code IS NULL OR (m.status IN ('FAILED', 'SENDING') AND m.attempts < 3 AND m.at < ?6)) LIMIT ?7 " +
                "ON CONFLICT(code, slot) DO UPDATE SET status = 'SENDING', attempts = reminders.attempts + 1, claim = excluded.claim, at = excluded.at",
                slot, claim, t, eventId, due, t - 10 * 60e3, limit);
            if (!res.meta.changes) return [];
            return (await all("SELECT r.*, s.last_in FROM reminders m JOIN registrations r ON r.code = m.code " +
                "LEFT JOIN sessions s ON s.user = r.user WHERE m.claim = ?", claim)).map(toReg);
        },
        saveReminderResults: (slot, results) => results.length && d1.batch(results.map(x => d1.prepare(
            "UPDATE reminders SET status = ?, message_id = ?, error = ? WHERE code = ? AND slot = ?")
            .bind(x.error ? "FAILED" : "SENT", x.messageId ?? null, x.error ? x.error.slice(0, 300) : null, x.code, slot))),
        deliveryFailed: (messageId, error) => run(
            "UPDATE reminders SET status = 'FAILED', error = ? WHERE message_id = ?", String(error).slice(0, 300), messageId),

        async eventTotals() {
            const regs = await all("SELECT event_id, SUM(people) AS people, SUM(admitted) AS arrived, SUM(total) AS money " +
                "FROM registrations WHERE status = 'CONFIRMED' GROUP BY event_id");
            const rems = await all("SELECT r.event_id, m.status, COUNT(*) AS n, MAX(m.error) AS error FROM reminders m " +
                "JOIN registrations r ON r.code = m.code GROUP BY r.event_id, m.status");
            const out = {};
            const at = (id) => (out[id] ||= { people: 0, arrived: 0, money: 0, reminded: 0, failed: 0, error: "" });
            for (const r of regs) Object.assign(at(r.event_id), { people: r.people, arrived: r.arrived, money: r.money });
            for (const r of rems) {
                if (r.status === "SENT") at(r.event_id).reminded = r.n;
                if (r.status === "FAILED") Object.assign(at(r.event_id), { failed: r.n, error: r.error || "" });
            }
            return out;
        },

        async firstTime(messageId) {
            return (await run("INSERT OR IGNORE INTO seen_messages (id, at) VALUES (?, ?)", messageId, now())).meta.changes === 1;
        },
        async tooManyLogins(ip) {
            const row = await first("SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND at > ?", ip, now() - 15 * 60e3);
            return Number(row.n) >= 10;
        },
        loginFailed: (ip) => run("INSERT INTO login_attempts (ip, at) VALUES (?, ?)", ip, now()),

        // The latest problem with WhatsApp messages, shown on the staff page.
        noteProblem: (text) => run("INSERT INTO notes (name, text, at) VALUES ('problem', ?, ?) " +
            "ON CONFLICT(name) DO UPDATE SET text = excluded.text, at = excluded.at", String(text).slice(0, 400), now()),
        async messageHealth() {
            const row = await first("SELECT (SELECT MAX(last_in) FROM sessions) AS last_in, " +
                "(SELECT text FROM notes WHERE name = 'problem') AS problem, (SELECT at FROM notes WHERE name = 'problem') AS problem_at");
            return { lastIn: row.last_in, problem: row.problem, problemAt: row.problem_at };
        },

        cleanup: () => d1.batch([
            d1.prepare("DELETE FROM seen_messages WHERE at < ?").bind(now() - 3 * 86400e3),
            d1.prepare("DELETE FROM login_attempts WHERE at < ?").bind(now() - 86400e3),
            // The prompt was never sent (e.g. a crash): free the place.
            d1.prepare("UPDATE registrations SET status = 'FAILED', fail_reason = 'Prompt was not sent' " +
                "WHERE status = 'PENDING' AND checkout_request_id IS NULL AND created_at < ?").bind(now() - 10 * 60e3)
        ])
    };
}
