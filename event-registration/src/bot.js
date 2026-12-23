/* The WhatsApp conversation: events, registration, M-Pesa payment, QR tickets and reminders. */
import catalog from "./events.js";
import { normalizePhone } from "./mpesa.js";
import { kenyaTime, longDate, shortDate, timeRange, howSoon, reminderTimes } from "./schedule.js";

const MAX_QTY = 10;
const GIVE_UP_MS = 10 * 60e3;          // a payment nobody answered for this long is closed
const CHAT_WINDOW_MS = 23.5 * 3600e3;  // WhatsApp allows ordinary messages for 24 hours after the person's last one
// The free Cloudflare plan allows 50 outside calls per run. These two together stay under it.
const PAYMENTS_PER_RUN = 4;
const REMINDERS_PER_RUN = 12;

const FAILURE_TEXT = {
    1: "Your M-Pesa balance was not enough.",
    1001: "Another M-Pesa payment was in progress on your phone. Wait a minute and try again.",
    1032: "You cancelled the M-Pesa prompt.",
    1037: "We could not reach your phone, or the prompt timed out.",
    2001: "The M-Pesa PIN was wrong."
};
const HELLO = ["hi", "hello", "hey", "menu", "start", "home", "habari", "niaje", "mambo", "sasa"];
const TEMPLATE_NAME_LIMIT = 60;

export const money = (n) => `${catalog.currency} ${Number(n).toLocaleString("en-KE")}`;
export const eventById = (id) => catalog.events.find(e => e.id === id);
export const ticketName = (e, id) => ((e && e.tickets.find(t => t.id === id)) || { name: id }).name;
const live = (x) => x.active !== false;
const showPhone = (p) => "0" + p.slice(3);

// M-Pesa is on Safaricom lines. Numbers from Airtel (073, 078, 0750-0756, 0762, 010) and Telkom (077)
// ranges are not offered for payment; the person is asked for their M-Pesa number instead.
export const maybeMpesa = (p) => !!p && !/^254(73|78|77|75[0-6]|762|10)/.test(p);

export function createBot({ db, wa, mpesa, businessName, publicUrl, now = Date.now, log = console, defer = () => {} }) {
    const picture = (e) => `${publicUrl}/images/${(e && e.image) || catalog.logo}`;
    const upcoming = () => catalog.events.filter(e => live(e) && kenyaTime(e.starts) > now())
        .sort((a, b) => kenyaTime(a.starts) - kenyaTime(b.starts));
    const openEvent = (id) => upcoming().find(e => e.id === id);

    async function placesLeft(e) {
        const taken = await db.taken(e.id);
        return (t) => t.capacity ? Math.max(0, t.capacity - (t.sold || 0) - (taken[t.id] || 0)) : Infinity;
    }

    /* ---------- incoming messages ---------- */

    async function handleMessage({ from, name, text, replyId }) {
        const s = await db.getSession(from);
        if (name) s.whatsappName = name;
        const input = String(text || "").trim();
        const word = input.toLowerCase();
        try {
            if (replyId) return await onButton(from, s, replyId);
            const link = /^register\s+([\w-]+)/i.exec(input);      // from a poster link or QR code
            if (link && openEvent(link[1].toLowerCase())) { reset(s); return await showEvent(from, link[1].toLowerCase()); }
            if (HELLO.includes(word)) { reset(s); return await menu(from, s); }
            if (word === "cancel" || word === "stop") { reset(s); return await wa.text(from, "Cancelled. Type *menu* to start again."); }
            if (word === "ticket" || word === "tickets") return await myTickets(from);
            return await onTyped(from, s, input);
        } finally {
            await db.saveSession(from, s);
        }
    }

    async function onButton(from, s, id) {
        const [cmd, a, b] = id.split(":");
        switch (cmd) {
            case "EVENTS": return showEvents(from);
            case "TICKETS": return myTickets(from);
            case "EVT": return showEvent(from, a);
            case "TKT": return askQty(from, s, a, b);
            case "QTY": return gotQty(from, s, Number(a));
            case "PAY": return pay(from, s, normalizePhone(from));
            case "OTHER":
                if (!s.pending || !s.pending.name) return expired(from);
                s.step = "phone";
                return wa.text(from, "Type the M-Pesa number to pay with, e.g. 0712345678");
            case "CANCEL": reset(s); return wa.text(from, "Cancelled. Nothing was charged. Type *menu* to start again.");
            case "STATUS": return checkPayment(from, a);
            case "RETRY": return retry(from, s, a);
            case "T": {
                const r = await db.byCode(a);
                return r && r.user === from && r.status === "CONFIRMED" ? sendTicket(r) : wa.text(from, "We could not find that ticket.");
            }
            default: return menu(from, s);
        }
    }

    async function onTyped(from, s, input) {
        if (s.step === "qty") return gotQty(from, s, Number(input));
        if (s.step === "name") {
            const name = input.replace(/\s+/g, " ");
            if (name.length < 2 || name.length > TEMPLATE_NAME_LIMIT) return wa.text(from, "Please type the full name for the ticket.");
            return gotName(from, s, name);
        }
        if (s.step === "phone") {
            const phone = normalizePhone(input);
            return phone ? pay(from, s, phone) : wa.text(from, "That doesn't look like a Kenyan mobile number. Try again, e.g. 0712345678");
        }
        return menu(from, s);
    }

    /* ---------- choosing ---------- */

    const expired = (from) => wa.text(from, "That registration has expired. Type *menu* to start again.");

    function menu(from, s) {
        const first = (s.whatsappName || "").split(" ")[0];
        return wa.buttons(from, `👋 Hi${first ? " " + first : ""}! Welcome to ${businessName} events.\n\nRegister here and get your QR ticket in this chat.`, [
            { id: "EVENTS", title: "🎟️ See events" },
            { id: "TICKETS", title: "My tickets" }
        ], picture());
    }

    async function showEvents(from) {
        const list = upcoming().slice(0, 10);
        if (!list.length) return wa.text(from, "There are no upcoming events right now. Please check again soon.");
        if (list.length === 1) return showEvent(from, list[0].id);
        const rows = [];
        for (const e of list) {
            const left = await placesLeft(e);
            const open = e.tickets.filter(t => live(t) && left(t) > 0);
            const low = Math.min(...open.map(t => t.price));
            const price = !open.length ? "FULL" : open.length > 1 ? `from ${low ? money(low) : "free"}` : low ? money(low) : "Free";
            rows.push({ id: `EVT:${e.id}`, title: e.title, description: `${shortDate(kenyaTime(e.starts))} · ${price}` });
        }
        return wa.list(from, "🎟️ *Upcoming events*\n\nTap *View events* and pick one.", "View events", rows);
    }

    async function showEvent(from, id) {
        const e = openEvent(id);
        if (!e) return wa.text(from, "Registration for that event is closed. Type *menu* to see other events.");
        const left = await placesLeft(e);
        const types = e.tickets.filter(live);
        const open = types.filter(t => left(t) > 0);
        const lines = types.map(t => {
            const n = left(t);
            return `• ${t.name}: ${t.price ? money(t.price) : "Free"}${n === Infinity ? "" : n ? ` (${n} left)` : " (FULL)"}`;
        });
        const text = `*${e.title}*\n\n📅 ${longDate(kenyaTime(e.starts))}\n🕐 ${timeRange(e)}\n📍 ${e.venue}` +
            `${e.description ? `\n\n${e.description}` : ""}\n\n${lines.join("\n")}`;
        if (!open.length) return wa.buttons(from, text + "\n\nThis event is full.", [{ id: "EVENTS", title: "Other events" }], picture(e));
        if (open.length <= 3) return wa.buttons(from, text, open.map(t => ({ id: `TKT:${e.id}:${t.id}`, title: open.length === 1 ? "Register" : t.name })), picture(e));
        await wa.image(from, picture(e), text);
        return wa.list(from, "Choose your ticket.", "Choose ticket",
            open.map(t => ({ id: `TKT:${e.id}:${t.id}`, title: t.name, description: t.price ? money(t.price) : "Free" })));
    }

    async function askQty(from, s, eventId, ticketId) {
        const e = openEvent(eventId);
        const t = e && e.tickets.find(x => live(x) && x.id === ticketId);
        if (!t) return wa.text(from, "That ticket is no longer available. Type *menu* to start again.");
        s.step = "qty";
        s.pending = { eventId, ticketId };
        return wa.buttons(from, `*${t.name}*, ${t.price ? money(t.price) + " each" : "free"}.\n\nHow many? Tap below or type a number up to ${MAX_QTY}.`,
            [1, 2, 3].map(n => ({ id: `QTY:${n}`, title: String(n) })));
    }

    async function gotQty(from, s, qty) {
        const e = s.pending && openEvent(s.pending.eventId);
        if (!e) { reset(s); return expired(from); }
        if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return wa.text(from, `Please type a number from 1 to ${MAX_QTY}.`);
        const n = (await placesLeft(e))(e.tickets.find(t => t.id === s.pending.ticketId));
        if (qty > n) return wa.text(from, n ? `Only ${n} left. Type a smaller number.` : "Sorry, that ticket is now full. Type *menu* to pick another.");
        s.pending.qty = qty;
        s.step = "name";
        return wa.text(from, qty > 1
            ? `What name should the ticket be under? One QR code covers all ${qty} tickets.`
            : "What name should be on the ticket? Type the full name.");
    }

    async function gotName(from, s, name) {
        const p = s.pending;
        const e = p && openEvent(p.eventId);
        const t = e && e.tickets.find(x => live(x) && x.id === p.ticketId);
        if (!t) { reset(s); return expired(from); }
        p.name = name;
        p.total = t.price * p.qty;
        if (!p.total) return pay(from, s, null);
        const head = `🧾 *${e.title}*\n${p.qty} × ${t.name}\nName: ${name}\n\n*Total: ${money(p.total)}*`;
        const phone = normalizePhone(from);
        if (!maybeMpesa(phone)) {
            s.step = "phone";
            return wa.text(from, `${head}\n\nType the M-Pesa (Safaricom) number to pay with, e.g. 0712345678`);
        }
        s.step = "confirm";
        return wa.buttons(from, `${head}\n\nPay with M-Pesa number *${showPhone(phone)}*?`, [
            { id: "PAY", title: "Pay now" },
            { id: "OTHER", title: "Use other number" },
            { id: "CANCEL", title: "Cancel" }
        ]);
    }

    /* ---------- paying ---------- */

    async function pay(from, s, phone) {
        const p = s.pending;
        const e = p && p.name && openEvent(p.eventId);
        const t = e && e.tickets.find(x => live(x) && x.id === p.ticketId);
        reset(s);
        if (!t) return expired(from);
        const total = t.price * p.qty;     // always today's price from events.js
        const reg = await db.register({ user: from, phone, eventId: e.id, ticketId: t.id, qty: p.qty, people: p.qty * (t.admits || 1), name: p.name, total },
            t.capacity ? t.capacity - (t.sold || 0) : Number.MAX_SAFE_INTEGER);
        if (!reg) return wa.text(from, "Sorry, those places were just taken. Type *menu* to pick again.");

        if (!total) {
            await db.confirm(reg.code);
            return sendTicket(await db.byCode(reg.code), true);
        }
        try {
            const { checkoutRequestId } = await mpesa.stkPush({ phone, amount: total, reference: reg.code, description: "Event ticket" });
            await db.setCheckoutId(reg.code, checkoutRequestId);
            if (mpesa.mock) defer(new Promise(r => setTimeout(r, 3000)).then(() =>
                handleCallback({ checkoutRequestId, resultCode: 0, receipt: "TEST" + reg.code })));
        } catch (err) {
            log.error(`M-Pesa prompt failed for ${reg.code}: ${err.message}`);
            await db.fail(reg.code, err.message);
            return wa.buttons(from, "Sorry, we couldn't send the M-Pesa prompt. Check that it is a Safaricom M-Pesa number, then try again.", [
                { id: `RETRY:${reg.code}`, title: "Try again" }
            ]);
        }
        return wa.buttons(from, `📲 We sent an M-Pesa prompt to *${showPhone(phone)}* for *${money(total)}*.\n\nEnter your PIN on that phone. Your QR ticket arrives here once it goes through.`,
            [{ id: `STATUS:${reg.code}`, title: "Check payment" }]);
    }

    // How a payment ended: from Safaricom's message, "Check payment", or the check every minute.
    async function settle(reg, { resultCode, resultDesc, receipt }) {
        if (resultCode === 0) {
            if (await db.confirm(reg.code, receipt)) await sendTicket(await db.byCode(reg.code), true);
        } else if (await db.fail(reg.code, resultDesc)) {
            await wa.buttons(reg.user, `❌ The payment did not go through.\n\n${FAILURE_TEXT[resultCode] || resultDesc || ""}`, [
                { id: `RETRY:${reg.code}`, title: "Try again" },
                { id: "CANCEL", title: "Cancel" }
            ]);
        }
    }

    // A "paid" message is only believed once Safaricom confirms it when asked.
    async function handleCallback(result) {
        const reg = await db.byCheckoutId(result.checkoutRequestId);
        if (!reg) return log.warn("Payment message for an unknown checkout " + result.checkoutRequestId);
        if (reg.status === "CONFIRMED") return;
        if (result.resultCode !== 0) return settle(reg, result);
        if (result.receipt) await db.saveReceipt(reg.code, result.receipt);
        const check = await mpesa.stkQuery(reg.checkoutRequestId);
        if (check.done && check.resultCode === 0) return settle(reg, { resultCode: 0, receipt: result.receipt });
        log.warn(`${reg.code}: reported as paid, but Safaricom has not confirmed it yet`);
    }

    async function checkPayments() {
        for (const reg of await db.unansweredPayments(45e3, PAYMENTS_PER_RUN)) {
            try {
                const q = await mpesa.stkQuery(reg.checkoutRequestId);
                if (q.done) await settle(reg, q);
                else if (now() - reg.createdAt > GIVE_UP_MS) await settle(reg, { resultCode: 1037 });
            } catch (err) { log.error(`Payment check failed for ${reg.code}: ${err.message}`); }
        }
    }

    async function checkPayment(from, code) {
        const reg = await db.byCode(code);
        if (!reg || reg.user !== from) return wa.text(from, "We could not find that registration.");
        if (reg.status === "CONFIRMED") return sendTicket(reg);
        if (reg.status === "PENDING" && reg.checkoutRequestId) {
            const q = await mpesa.stkQuery(reg.checkoutRequestId);
            if (q.done) return settle(reg, q);
            return wa.buttons(from, "⏳ M-Pesa hasn't confirmed it yet. Enter your PIN if you see the prompt.", [
                { id: `STATUS:${code}`, title: "Check again" }, { id: `RETRY:${code}`, title: "Send prompt again" }]);
        }
        return wa.buttons(from, "That payment did not go through.", [{ id: `RETRY:${code}`, title: "Try again" }]);
    }

    async function retry(from, s, code) {
        const old = await db.byCode(code);
        if (!old || old.user !== from) return menu(from, s);
        if (old.status === "CONFIRMED") return sendTicket(old);
        if (old.checkoutRequestId) {   // make sure the first prompt wasn't paid after all
            const q = await mpesa.stkQuery(old.checkoutRequestId);
            if (q.done && q.resultCode === 0) return settle(old, q);
        }
        await db.fail(code, "Replaced by a new attempt");
        s.pending = { eventId: old.eventId, ticketId: old.ticketId, qty: old.qty };
        return gotName(from, s, old.name);
    }

    /* ---------- tickets ---------- */

    function ticketText(r, e, head) {
        return `${head}\n\n*${e.title}*\n📅 ${longDate(kenyaTime(e.starts))}\n🕐 ${timeRange(e)}\n📍 ${e.venue}` +
            `${e.link ? `\n🔗 ${e.link}` : ""}\n\n${r.qty} × ${ticketName(e, r.ticketId)}\nName: ${r.name}\nTicket code: *${r.code}*` +
            `${r.receipt ? `\nM-Pesa receipt: ${r.receipt}` : ""}\n\nShow this QR code at the entrance${r.people > 1 ? `. It lets in ${r.people} people` : ""}.`;
    }

    async function sendTicket(r, isNew, head) {
        const e = eventById(r.eventId);
        if (!e) return wa.text(r.user, `Your ticket code is ${r.code}.`);
        const text = ticketText(r, e, head || (isNew ? "✅ *You are registered!*" : "🎟️ *Your ticket*"));
        try {
            const id = await wa.image(r.user, `${publicUrl}/qr/${r.token}.png`, text);
            if (!head) await db.setTicketMessage(r.code, id);
            return id;
        } catch (err) {
            log.error(`QR picture failed for ${r.code}: ${err.message}`);
            return wa.text(r.user, ticketLink(r, text));
        }
    }

    const ticketLink = (r, text) => `${text}\n\nOpen your QR code here: ${publicUrl}/t/${r.token}`;

    // WhatsApp reports some failures only later, e.g. when it could not fetch the QR picture.
    // Someone who has paid must still get their ticket, so it goes out again as text with a link.
    async function handleDeliveryFailure({ id, error }) {
        await db.deliveryFailed(id, error);
        const r = await db.byTicketMessage(id);
        const e = r && eventById(r.eventId);
        if (e) await wa.text(r.user, ticketLink(r, ticketText(r, e, "🎟️ *Your ticket*")));
    }

    async function myTickets(from) {
        const list = (await db.ticketsOf(from)).filter(r => {
            const e = eventById(r.eventId);
            return e && kenyaTime(e.ends || e.starts) > now();
        });
        if (!list.length) return wa.buttons(from, "You have no tickets for upcoming events.", [{ id: "EVENTS", title: "🎟️ See events" }]);
        if (list.length === 1) return sendTicket(list[0]);
        return wa.list(from, "🎟️ *Your tickets*\n\nPick one to see its QR code.", "View tickets", list.map(r => {
            const e = eventById(r.eventId);
            return { id: `T:${r.code}`, title: e.title, description: `${shortDate(kenyaTime(e.starts))} · ${r.qty} × ${ticketName(e, r.ticketId)}` };
        }));
    }

    /* ---------- reminders ---------- */

    // If the person wrote in the last 24 hours they get the QR ticket directly. Otherwise they get the
    // approved template, whose button brings up the QR ticket.
    async function remind(r) {
        const e = eventById(r.eventId);
        const start = kenyaTime(e.starts);
        const soon = howSoon(start, now());
        if (now() - r.lastIn < CHAT_WINDOW_MS) return sendTicket(r, false, `⏰ *Reminder: your event is ${soon}*`);
        return wa.template(r.user, [r.name, e.title, `${longDate(start)} (${soon})`, timeRange(e), e.venue, r.code], `T:${r.code}`);
    }

    async function sendReminders() {
        let room = REMINDERS_PER_RUN;
        for (const e of upcoming()) for (const t of reminderTimes(e, catalog.reminders)) {
            if (room <= 0) return;
            if (now() < t.due || now() >= t.until) continue;
            const people = await db.claimReminders(e.id, t.slot, t.due, room);
            room -= people.length;
            await db.saveReminderResults(t.slot, await Promise.all(people.map(async (r) => {
                try { return { code: r.code, messageId: await remind(r) }; }
                catch (err) { log.error(`Reminder failed for ${r.code}: ${err.message}`); return { code: r.code, error: err.message }; }
            })));
        }
    }

    function reset(s) { s.step = "idle"; s.pending = null; }

    return { handleMessage, handleDeliveryFailure, handleCallback, checkPayments, sendReminders };
}
