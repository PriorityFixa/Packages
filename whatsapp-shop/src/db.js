/* Everything WhatsApp Shop saves, in Cloudflare D1 (SQLite). Table layout: schema.sql */

const HOLD_MS = 5 * 60 * 1000;   // seats are held this long while someone is paying

export function createDb(d1) {
    const now = () => new Date().toISOString();
    // Made here as well as in schema.sql, so databases set up earlier get it too.
    const loginTable = () => d1.prepare("CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, at TEXT NOT NULL)").run();

    function toOrder(row) {
        if (!row) return null;
        return {
            ref: row.ref, user: row.user, phone: row.phone, kind: row.kind,
            eventId: row.event_id, ticketId: row.ticket_id, qty: row.qty, attendee: row.attendee,
            items: row.items ? JSON.parse(row.items) : null, summary: row.summary, total: row.total,
            status: row.status, checkoutRequestId: row.checkout_request_id, receipt: row.receipt,
            paidAmount: row.paid_amount, failReason: row.fail_reason, createdAt: row.created_at, paidAt: row.paid_at
        };
    }

    return {
        async getSession(user) {
            const row = await d1.prepare("SELECT data FROM sessions WHERE user = ?").bind(user).first();
            const s = row ? JSON.parse(row.data) : {};
            return { step: "idle", cart: [], pending: null, checkout: null, ...s };
        },

        async saveSession(user, s) {
            await d1.prepare(
                "INSERT INTO sessions (user, data, updated_at) VALUES (?, ?, ?) " +
                "ON CONFLICT(user) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at"
            ).bind(user, JSON.stringify(s), now()).run();
        },

        async createOrder(o) {
            const order = { ref: newRef(), status: "PENDING", createdAt: now(), ...o };
            await d1.prepare(
                "INSERT INTO orders (ref, user, phone, kind, event_id, ticket_id, qty, attendee, items, summary, total, status, created_at, paid_at) " +
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            ).bind(order.ref, order.user, order.phone ?? null, order.kind, order.eventId ?? null, order.ticketId ?? null,
                order.qty ?? 1, order.attendee ?? null, order.items ? JSON.stringify(order.items) : null,
                order.summary, order.total, order.status, order.createdAt, order.paidAt ?? null).run();
            return order;
        },

        async setCheckoutId(ref, checkoutRequestId) {
            await d1.prepare("UPDATE orders SET checkout_request_id = ? WHERE ref = ?").bind(checkoutRequestId, ref).run();
        },

        async orderByRef(ref) {
            return toOrder(await d1.prepare("SELECT * FROM orders WHERE ref = ?").bind(ref).first());
        },

        async orderByCheckoutId(id) {
            return toOrder(await d1.prepare("SELECT * FROM orders WHERE checkout_request_id = ?").bind(id).first());
        },

        async recentOrders(user, limit = 5) {
            const { results } = await d1.prepare("SELECT * FROM orders WHERE user = ? ORDER BY created_at DESC LIMIT ?")
                .bind(user, limit).all();
            return results.map(toOrder);
        },

        async listOrders(status, limit = 500) {
            const q = status
                ? d1.prepare("SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC LIMIT ?").bind(status, limit)
                : d1.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT ?").bind(limit);
            return (await q.all()).results.map(toOrder);
        },

        // True only for the one call that moves the order from PENDING to PAID.
        async markPaid(ref, { receipt, amount }) {
            const r = await d1.prepare(
                "UPDATE orders SET status = 'PAID', receipt = COALESCE(?, receipt), paid_amount = ?, paid_at = ? WHERE ref = ? AND status = 'PENDING'"
            ).bind(receipt ?? null, amount ?? null, now(), ref).run();
            return r.meta.changes === 1;
        },

        async saveReceipt(ref, receipt) {
            await d1.prepare("UPDATE orders SET receipt = ? WHERE ref = ? AND receipt IS NULL").bind(receipt, ref).run();
        },

        async markFailed(ref, reason) {
            const r = await d1.prepare("UPDATE orders SET status = 'FAILED', fail_reason = ? WHERE ref = ? AND status = 'PENDING'")
                .bind(String(reason || "").slice(0, 300), ref).run();
            return r.meta.changes === 1;
        },

        // Seats taken in WhatsApp Shop: paid, plus payments still in progress.
        async seatsTaken(eventId, ticketId) {
            const since = new Date(Date.now() - HOLD_MS).toISOString();
            const row = await d1.prepare(
                "SELECT COALESCE(SUM(qty), 0) AS n FROM orders WHERE event_id = ? AND ticket_id = ? " +
                "AND (status = 'PAID' OR (status = 'PENDING' AND created_at > ?))"
            ).bind(eventId, ticketId, since).first();
            return Number(row.n);
        },

        // Payments waiting longer than olderThanMs: the scheduled check asks M-Pesa about these.
        async pendingPayments(olderThanMs) {
            const before = new Date(Date.now() - olderThanMs).toISOString();
            const { results } = await d1.prepare(
                "SELECT * FROM orders WHERE status = 'PENDING' AND checkout_request_id IS NOT NULL AND created_at < ? ORDER BY created_at LIMIT 50"
            ).bind(before).all();
            return results.map(toOrder);
        },

        // True the first time a WhatsApp message id is seen.
        async firstTime(messageId) {
            const r = await d1.prepare("INSERT OR IGNORE INTO seen_messages (id, at) VALUES (?, ?)").bind(messageId, now()).run();
            return r.meta.changes === 1;
        },

        // 10 wrong admin tokens in 15 minutes: that address must wait.
        async tooManyLogins(ip) {
            await loginTable();
            const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
            const row = await d1.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND at > ?").bind(ip, since).first();
            return Number(row.n) >= 10;
        },

        async loginFailed(ip) {
            await d1.prepare("INSERT INTO login_attempts (ip, at) VALUES (?, ?)").bind(ip, now()).run();
        },

        async cleanup() {
            const old = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
            await d1.prepare("DELETE FROM seen_messages WHERE at < ?").bind(old).run();
            await loginTable();
            await d1.prepare("DELETE FROM login_attempts WHERE at < ?").bind(old).run();
        }
    };
}

function newRef() {
    const b = new Uint8Array(4);
    crypto.getRandomValues(b);
    return [...b].map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase();
}
