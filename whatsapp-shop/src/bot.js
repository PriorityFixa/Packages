/* The WhatsApp Shop conversation: menus, cart, event registration, M-Pesa checkout, receipts. */
import catalog from "./catalog.js";
import { normalizePhone } from "./mpesa.js";

const PAGE_SIZE = 9;       // a WhatsApp list holds 10 rows; one is kept for "More items"
const MAX_QTY = 20;
const GIVE_UP_MS = 10 * 60 * 1000;   // a payment nobody answered for this long is marked failed

const FAILURE_TEXT = {
    1: "Your M-Pesa balance was not enough.",
    1032: "You cancelled the M-Pesa prompt.",
    1037: "We could not reach your phone, or the prompt timed out.",
    2001: "The M-Pesa PIN was wrong.",
    1001: "Another M-Pesa payment was in progress on your phone. Wait a minute and try again."
};

const active = (x) => x && x.active !== false;
const products = () => catalog.products.filter(active);
const events = () => catalog.events.filter(active);
const findProduct = (id) => products().find(p => p.id === id);
const findEvent = (id) => events().find(e => e.id === id);
const findTicket = (e, id) => e && e.tickets.filter(active).find(t => t.id === id);

export function money(n) {
    return `${catalog.currency} ${Number(n).toLocaleString("en-KE")}`;
}
const showPhone = (p) => "0" + p.slice(3);
const niceDate = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/* deps: { db, wa, mpesa, businessName, log, defer } — defer(promise) keeps work running after the reply */
export function createBot({ db, wa, mpesa, businessName = "our shop", publicUrl = "", catalogId = "", flowId = "", flowDraft = false, log = console, defer = () => {} }) {
    // Picture address: a full https link, or a file name in public/images/ served by this Worker.
    const picture = (name) => !name ? undefined
        : /^https:\/\//.test(name) ? name
        : publicUrl ? `${publicUrl.replace(/\/+$/, "")}/images/${name}` : undefined;

    /* ---------- entry points ---------- */

    async function handleMessage({ from, name, text, replyId, order, flow }) {
        const s = await db.getSession(from);
        if (name) s.name = name;
        const input = String(replyId || text || "").trim();
        const word = input.toLowerCase();
        try {
            if (["hi", "hello", "hey", "menu", "start", "home", "0", "habari", "niaje", "mambo"].includes(word) || input === "MENU") {
                reset(s);
                return await mainMenu(from, s);
            }
            if (word === "cancel" || input === "CANCEL") {
                reset(s);
                await wa.text(from, "Cancelled. Nothing was charged.");
                return await mainMenu(from, s);
            }
            if (flow) return await placeFlowOrder(from, s, flow);
            if (order) return await placeCatalogOrder(from, s, order);
            if (replyId) return await onButton(from, s, replyId);
            return await onTyped(from, s, input);
        } finally {
            await db.saveSession(from, s);
        }
    }

    // How a payment ended, from Safaricom's callback, a status check or the scheduled check.
    async function settle(order, { resultCode, resultDesc, receipt, amount }) {
        if (!order || order.status !== "PENDING") return;
        if (resultCode === 0) {
            if (!(await db.markPaid(order.ref, { receipt, amount: amount ?? order.total }))) return; // someone else got here first
            if (amount !== undefined && Number(amount) !== order.total) {
                log.warn(`Order ${order.ref}: paid ${amount} but total is ${order.total}`);
            }
            const paid = await db.orderByRef(order.ref);
            if (paid.kind === "shop") {
                const s = await db.getSession(paid.user);
                s.cart = [];
                await db.saveSession(paid.user, s);
            }
            await wa.text(paid.user, receiptText(paid));
            await wa.buttons(paid.user, "😊 Anything else we can help with?", [
                { id: "SHOP", title: "Shop items" },
                { id: "EVENTS", title: "Events" },
                { id: "DONE", title: "No, I'm done" }
            ]);
        } else {
            if (!(await db.markFailed(order.ref, resultDesc))) return;
            const why = FAILURE_TEXT[resultCode] || resultDesc || "The payment did not go through.";
            await wa.buttons(order.user, `❌ Payment for order ${order.ref} did not go through.\n\n${why}`, [
                { id: `RETRY:${order.ref}`, title: "Try again" },
                { id: "MENU", title: "Main menu" }
            ]);
        }
    }

    // Safaricom's callback. A success is only believed once Safaricom confirms it when asked.
    async function handleCallback(result) {
        const order = await db.orderByCheckoutId(result.checkoutRequestId);
        if (!order) { log.warn("Callback for unknown checkout " + result.checkoutRequestId); return; }
        if (result.resultCode !== 0) return settle(order, result);
        if (result.receipt) await db.saveReceipt(order.ref, result.receipt);
        const check = await mpesa.stkQuery(order.checkoutRequestId);
        if (check.done && check.resultCode === 0) {
            return settle(order, { resultCode: 0, receipt: result.receipt, amount: result.amount });
        }
        log.warn(`Order ${order.ref}: callback said paid but Safaricom did not confirm yet; left pending`);
    }

    // Runs every minute: asks Safaricom about payments whose callback never came.
    async function checkPending() {
        for (const order of await db.pendingPayments(45 * 1000)) {
            const q = await mpesa.stkQuery(order.checkoutRequestId);
            if (q.done) await settle(order, { resultCode: q.resultCode, resultDesc: q.resultDesc, receipt: order.receipt || undefined });
            else if (Date.now() - Date.parse(order.createdAt) > GIVE_UP_MS) {
                await settle(order, { resultCode: 1037, resultDesc: "No answer from M-Pesa" });
            }
        }
        await db.cleanup();
    }

    /* ---------- buttons and list picks ---------- */

    async function onButton(from, s, id) {
        const i = id.indexOf(":");
        const cmd = i < 0 ? id : id.slice(0, i);
        const arg = i < 0 ? "" : id.slice(i + 1);
        switch (cmd) {
            case "SHOP": return showProducts(from, Number(arg || 0));
            case "EVENTS": return showEvents(from);
            case "ORDERS": return showOrders(from);
            case "DONE": return wa.text(from, `Thank you for shopping with ${businessName}! 🙏 Type *hi* anytime to start again.`);
            case "CART": return showCart(from, s);
            case "CLEAR":
                s.cart = [];
                await wa.text(from, "Your cart is empty now.");
                return mainMenu(from, s);
            case "PROD": return askProductQty(from, s, arg);
            case "EVT": return showEvent(from, arg);
            case "TKT": { const [e, t] = arg.split("|"); return askTicketQty(from, s, e, t); }
            case "QTY": return gotQuantity(from, s, Number(arg));
            case "CHECKOUT": return checkoutCart(from, s);
            case "PAY": return pay(from, s, s.checkout && s.checkout.phone);
            case "OTHERNUM":
                if (!s.checkout) return mainMenu(from, s);
                s.step = "await_phone";
                return wa.text(from, "Type the M-Pesa number to pay with, e.g. 0712345678");
            case "STATUS": return checkStatus(from, arg);
            case "RETRY": return retry(from, s, arg);
            default: return mainMenu(from, s);
        }
    }

    /* ---------- typed text ---------- */

    async function onTyped(from, s, input) {
        if (s.step === "await_qty") {
            const n = Number(input);
            if (!Number.isInteger(n) || n < 1 || n > MAX_QTY) return wa.text(from, `Please type a number from 1 to ${MAX_QTY}, or *menu* to start again.`);
            return gotQuantity(from, s, n);
        }
        if (s.step === "await_name") {
            const name = input.replace(/\s+/g, " ");
            if (name.length < 2 || name.length > 60) return wa.text(from, "Please type the full name to put on the ticket.");
            return gotAttendee(from, s, name);
        }
        if (s.step === "await_phone") {
            const phone = normalizePhone(input);
            if (!phone) return wa.text(from, "That doesn't look like a Safaricom number. Try again, e.g. 0712345678");
            return pay(from, s, phone);
        }
        return mainMenu(from, s);
    }

    /* ---------- screens ---------- */

    async function mainMenu(from, s) {
        let flowFailed = false;
        const hello = s.name ? `👋 Hi ${s.name.split(" ")[0]}! ` : "👋 Hi! ";
        const count = s.cart.reduce((n, l) => n + l.qty, 0);
        const cartNote = count ? `\n\n🛒 You have *${count} item(s)* in your cart.` : "";
        if (flowId) {
            // App-like front: one tap opens the order form.
            try {
                await wa.flow(from, `${hello}Welcome to ${businessName}.\n\nTap *Order now* to pick an item or event ticket and pay with M-Pesa in one screen.`,
                    flowId, "🛒 Order now", "ORDER", picture(catalog.logo), flowDraft);
            } catch (err) {
                // If Meta refuses the form, keep the shop usable with the normal menu.
                log.error("Order now form failed: " + err.message);
                flowFailed = true;
            }
            if (!flowFailed) return wa.buttons(from, `Or browse step by step:${cartNote}`, [
                { id: "SHOP", title: "🛍️ Shop items" },
                { id: "EVENTS", title: "🎟️ Events" },
                count ? { id: "CART", title: "🛒 View cart" } : { id: "ORDERS", title: "📦 My orders" }
            ]);
        }
        return wa.buttons(from,
            `${hello}Welcome to ${businessName}.\n\n🛍️ Buy items\n🎟️ Register for events\n📲 Pay safely with M-Pesa${cartNote}\n\n*What would you like to do?*`,
            [
                { id: "SHOP", title: "🛍️ Shop items" },
                { id: "EVENTS", title: "🎟️ Events" },
                count ? { id: "CART", title: "🛒 View cart" } : { id: "ORDERS", title: "📦 My orders" }
            ], picture(catalog.logo));
    }

    async function showProducts(from, page) {
        const all = products();
        if (catalogId && all.length) {
            return wa.productList(from, "🛍️ Our items", "Tap an item to see it, add what you want to your cart, then send the cart. You'll pay with M-Pesa next.",
                catalogId, "Items", all.slice(0, 30).map(p => p.id));
        }
        const slice = all.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
        if (!slice.length) return wa.text(from, "No items are on sale right now.");
        const rows = slice.map(p => ({ id: `PROD:${p.id}`, title: p.name, description: `${money(p.price)} · ${p.description || ""}` }));
        if ((page + 1) * PAGE_SIZE < all.length) rows.push({ id: `SHOP:${page + 1}`, title: "More items ➡️" });
        return wa.list(from, "🛍️ *Our items*\n\nTap *View items* and pick one to add to your cart.", "View items", "Items", rows);
    }

    async function askProductQty(from, s, productId) {
        const p = findProduct(productId);
        if (!p) return wa.text(from, "That item is no longer available.");
        s.step = "await_qty";
        s.pending = { kind: "product", productId };
        return wa.buttons(from, `*${p.name}*\n${p.description ? "_" + p.description + "_\n" : ""}\n💰 Price: *${money(p.price)}*\n\nHow many would you like? Tap below or type a number.`,
            [1, 2, 3].map(n => ({ id: `QTY:${n}`, title: String(n) })), picture(p.image || catalog.logo));
    }

    async function seatsLeft(e, t) {
        if (!t.capacity) return Infinity;
        return Math.max(0, t.capacity - (t.sold || 0) - await db.seatsTaken(e.id, t.id));
    }

    async function showEvents(from) {
        const list = events().slice(0, 10);
        if (!list.length) return wa.text(from, "There are no upcoming events right now.");
        const rows = [];
        for (const e of list) {
            const tickets = e.tickets.filter(active);
            let open = false;
            for (const t of tickets) if (await seatsLeft(e, t) > 0) open = true;
            const prices = tickets.map(t => t.price);
            const from_ = Math.min(...prices);
            const price = from_ === 0 && Math.max(...prices) === 0 ? "Free" : (tickets.length > 1 ? "from " : "") + money(from_);
            rows.push({ id: `EVT:${e.id}`, title: e.title, description: `${niceDate(e.date)} · ${open ? price : "SOLD OUT"}` });
        }
        return wa.list(from, "🎟️ *Upcoming events*\n\nTap *View events* to see details and register.", "View events", "Events", rows);
    }

    async function showEvent(from, eventId) {
        const e = findEvent(eventId);
        if (!e) return wa.text(from, "That event is no longer available.");
        const lines = [];
        const open = [];
        for (const t of e.tickets.filter(active)) {
            const left = await seatsLeft(e, t);
            const seats = left === Infinity ? "" : left > 0 ? ` (${left} left)` : " (SOLD OUT)";
            lines.push(`• ${t.name}: ${t.price ? money(t.price) : "Free"}${seats}`);
            if (left > 0) open.push(t);
        }
        const pic = picture(e.image || catalog.logo);
        const text = `*${e.title}*\n\n📅 ${niceDate(e.date)}${e.time ? ", " + e.time : ""}\n📍 ${e.venue}${e.description ? "\n\n_" + e.description + "_" : ""}\n\n🎫 *Tickets*\n${lines.join("\n")}`;
        if (!open.length) {
            return wa.buttons(from, text, [{ id: "EVENTS", title: "Other events" }, { id: "MENU", title: "Main menu" }], pic);
        }
        if (open.length === 1) {
            return wa.buttons(from, text, [
                { id: `TKT:${e.id}|${open[0].id}`, title: "Register" },
                { id: "EVENTS", title: "Other events" }
            ], pic);
        }
        if (pic) await wa.image(from, pic, text); else await wa.text(from, text);
        return wa.list(from, "🎫 Choose your ticket type.", "Choose ticket", "Tickets",
            open.map(t => ({ id: `TKT:${e.id}|${t.id}`, title: t.name, description: t.price ? money(t.price) : "Free" })));
    }

    async function askTicketQty(from, s, eventId, ticketId) {
        const e = findEvent(eventId);
        const t = findTicket(e, ticketId);
        if (!t) return wa.text(from, "That ticket is no longer available.");
        s.step = "await_qty";
        s.pending = { kind: "event", eventId, ticketId };
        return wa.buttons(from, `How many *${t.name}* tickets for ${e.title}? Tap below or type a number.`,
            [1, 2, 3].map(n => ({ id: `QTY:${n}`, title: String(n) })));
    }

    async function gotQuantity(from, s, qty) {
        const p = s.pending;
        if (!p || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return mainMenu(from, s);

        if (p.kind === "product") {
            const prod = findProduct(p.productId);
            if (!prod) { reset(s); return wa.text(from, "That item is no longer available."); }
            const line = s.cart.find(l => l.productId === prod.id);
            if (line) line.qty = Math.min(MAX_QTY, line.qty + qty);
            else s.cart.push({ productId: prod.id, qty });
            reset(s);
            return wa.buttons(from, `✅ Added ${qty} × ${prod.name} to your cart.\n\n${cartText(s.cart)}`, [
                { id: "CHECKOUT", title: "Checkout" },
                { id: "SHOP", title: "Add more" },
                { id: "CLEAR", title: "Empty cart" }
            ]);
        }

        const e = findEvent(p.eventId);
        const t = findTicket(e, p.ticketId);
        if (!t) { reset(s); return wa.text(from, "That ticket is no longer available."); }
        const left = await seatsLeft(e, t);
        if (qty > left) {
            return wa.text(from, left > 0 ? `Only ${left} seat(s) left. Type a smaller number.` : "Sorry, this ticket is sold out. Type *menu* to start again.");
        }
        s.pending = { ...p, qty };
        s.step = "await_name";
        return wa.text(from, "✍️ What name should we put on the registration? Type the full name.");
    }

    async function gotAttendee(from, s, attendee) {
        const { eventId, ticketId, qty } = s.pending;
        const e = findEvent(eventId);
        const t = findTicket(e, ticketId);
        if (!t) { reset(s); return wa.text(from, "That ticket is no longer available."); }
        s.checkout = {
            kind: "event", eventId, ticketId, qty, attendee,
            total: t.price * qty,
            summary: `${qty} × ${e.title} (${t.name})\nName: ${attendee}`
        };
        if (s.checkout.total === 0) return pay(from, s, null); // free: no M-Pesa
        return confirm(from, s);
    }

    async function showCart(from, s) {
        if (!s.cart.length) return wa.text(from, "Your cart is empty. Type *menu* to start shopping.");
        return wa.buttons(from, cartText(s.cart), [
            { id: "CHECKOUT", title: "Checkout" },
            { id: "SHOP", title: "Add more" },
            { id: "CLEAR", title: "Empty cart" }
        ]);
    }

    // Answers from the "Order now" form: item "P:<product id>" or "T:<event id>|<ticket id>", qty, phone, attendee.
    // Prices come from catalog.js, never from the form.
    async function placeFlowOrder(from, s, f) {
        reset(s);
        const item = String(f.item || "");
        const qty = parseInt(String(f.qty || "1"), 10);
        if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
            return wa.text(from, `Please choose a quantity from 1 to ${MAX_QTY}. Type *menu* to try again.`);
        }
        const typed = String(f.phone || "").trim();
        const phone = typed ? normalizePhone(typed) : normalizePhone(from);
        if (typed && !phone) return wa.text(from, "That M-Pesa number doesn't look right. Type *menu* to try again.");

        if (item.startsWith("P:")) {
            const p = findProduct(item.slice(2));
            if (!p) return wa.text(from, "That item is no longer available. Type *menu* to start again.");
            s.checkout = { kind: "shop", items: [{ id: p.id, name: p.name, price: p.price, qty }],
                total: p.price * qty, summary: `${qty} × ${p.name}` };
        } else if (item.startsWith("T:")) {
            const [eventId, ticketId] = item.slice(2).split("|");
            const e = findEvent(eventId);
            const t = findTicket(e, ticketId);
            if (!t) return wa.text(from, "That ticket is no longer available. Type *menu* to start again.");
            const left = await seatsLeft(e, t);
            if (qty > left) return wa.text(from, left > 0 ? `Only ${left} seat(s) left for ${t.name}. Type *menu* to try again.` : `Sorry, ${t.name} is sold out. Type *menu* to pick another.`);
            const attendee = String(f.attendee || "").trim().slice(0, 60) || s.name || "Guest";
            s.checkout = { kind: "event", eventId, ticketId, qty, attendee, total: t.price * qty,
                summary: `${qty} × ${e.title} (${t.name})\nName: ${attendee}` };
        } else {
            return wa.text(from, "Please pick an item or ticket. Type *menu* to try again.");
        }
        if (s.checkout.total === 0) return pay(from, s, null);
        if (!phone) return confirm(from, s);
        s.checkout.phone = phone;
        return pay(from, s, phone);
    }

    // A cart sent from the WhatsApp catalogue. Prices come from catalog.js, never from the message.
    async function placeCatalogOrder(from, s, order) {
        reset(s);
        s.cart = [];
        for (const line of order) {
            const p = findProduct(line.id);
            if (!p || line.qty < 1) continue;
            const old = s.cart.find(l => l.productId === p.id);
            const qty = Math.min(MAX_QTY, (old ? old.qty : 0) + line.qty);
            if (old) old.qty = qty; else s.cart.push({ productId: p.id, qty });
        }
        if (!s.cart.length) return wa.text(from, "Sorry, those items are no longer available. Type *menu* to start again.");
        return checkoutCart(from, s);
    }

    async function checkoutCart(from, s) {
        const items = cartItems(s.cart);
        if (!items.length) return wa.text(from, "Your cart is empty. Type *menu* to start shopping.");
        s.checkout = {
            kind: "shop", items,
            total: items.reduce((n, i) => n + i.price * i.qty, 0),
            summary: items.map(i => `${i.qty} × ${i.name}`).join("\n")
        };
        return confirm(from, s);
    }

    async function confirm(from, s) {
        const c = s.checkout;
        c.phone = normalizePhone(from);
        s.pending = null;
        const head = `🧾 *Order summary*\n\n${c.summary}\n\n💰 *Total: ${money(c.total)}*`;
        if (!c.phone) {
            s.step = "await_phone";
            return wa.text(from, `${head}\n\n📱 Type the M-Pesa number to pay with, e.g. 0712345678`);
        }
        s.step = "confirm_pay";
        return wa.buttons(from, `${head}\n\n📱 Pay with M-Pesa number *${showPhone(c.phone)}*?`, [
            { id: "PAY", title: "✅ Pay now" },
            { id: "OTHERNUM", title: "Use other number" },
            { id: "CANCEL", title: "Cancel" }
        ]);
    }

    async function pay(from, s, phone) {
        const c = s.checkout;
        if (!c || (c.total > 0 && !phone)) return mainMenu(from, s);

        if (c.kind === "event") {
            const e = findEvent(c.eventId);
            const t = findTicket(e, c.ticketId);
            if (!t || c.qty > await seatsLeft(e, t)) {
                reset(s);
                return wa.text(from, "Sorry, those seats were just taken. Type *menu* to pick again.");
            }
        }

        const order = await db.createOrder({
            user: from, phone, kind: c.kind, total: c.total, summary: c.summary,
            ...(c.kind === "shop" ? { items: c.items } : { eventId: c.eventId, ticketId: c.ticketId, qty: c.qty, attendee: c.attendee })
        });
        reset(s);

        if (order.total === 0) {
            await db.markPaid(order.ref, { amount: 0 });
            return wa.text(from, receiptText(await db.orderByRef(order.ref)));
        }

        try {
            const res = await mpesa.stkPush({
                phone, amount: order.total, reference: order.ref,
                description: c.kind === "shop" ? "Shop order" : "Event ticket"
            });
            await db.setCheckoutId(order.ref, res.checkoutRequestId);
            if (mpesa.mock) {
                // Test mode: pretend the customer paid a few seconds later.
                defer(new Promise(r => setTimeout(r, 3000)).then(() =>
                    handleCallback({ checkoutRequestId: res.checkoutRequestId, resultCode: 0, receipt: "MOCK" + order.ref, amount: order.total })));
            }
        } catch (err) {
            log.error(`STK push failed for ${order.ref}: ${err.message}`);
            await db.markFailed(order.ref, err.message);
            return wa.buttons(from, "Sorry, we couldn't start the M-Pesa payment. Please try again in a moment.", [
                { id: `RETRY:${order.ref}`, title: "Try again" },
                { id: "MENU", title: "Main menu" }
            ]);
        }

        return wa.buttons(from,
            `📲 We sent an M-Pesa prompt to *${showPhone(phone)}* for *${money(order.total)}*.\n\n🔐 Enter your M-Pesa PIN on your phone to pay. We'll confirm here as soon as it goes through.\n\nOrder ref: ${order.ref}`,
            [{ id: `STATUS:${order.ref}`, title: "Check payment" }]);
    }

    async function checkStatus(from, ref) {
        let order = await db.orderByRef(ref);
        if (!order || order.user !== from) return wa.text(from, "We could not find that order.");
        if (order.status === "PENDING" && order.checkoutRequestId) {
            const q = await mpesa.stkQuery(order.checkoutRequestId);
            if (q.done) {
                await settle(order, { resultCode: q.resultCode, resultDesc: q.resultDesc, receipt: order.receipt || undefined });
                return; // settle already told the customer
            }
            return wa.buttons(from, `⏳ Still waiting for M-Pesa to confirm order ${order.ref}. Enter your PIN if you see the prompt.`, [
                { id: `STATUS:${order.ref}`, title: "Check again" },
                { id: `RETRY:${order.ref}`, title: "Send prompt again" }
            ]);
        }
        if (order.status === "PAID") return wa.text(from, receiptText(order));
        return wa.buttons(from, `Order ${order.ref} was not paid.`, [
            { id: `RETRY:${order.ref}`, title: "Try again" },
            { id: "MENU", title: "Main menu" }
        ]);
    }

    async function retry(from, s, ref) {
        const old = await db.orderByRef(ref);
        if (!old || old.user !== from) return mainMenu(from, s);
        if (old.status === "PAID") return wa.text(from, receiptText(old));
        if (old.status === "PENDING") {
            // Make sure the first prompt wasn't paid after all before sending another.
            if (old.checkoutRequestId) {
                const q = await mpesa.stkQuery(old.checkoutRequestId);
                if (q.done && q.resultCode === 0) return settle(old, { resultCode: 0, receipt: old.receipt || undefined });
            }
            await db.markFailed(old.ref, "Replaced by a new payment attempt");
        }
        s.checkout = {
            kind: old.kind, total: old.total, summary: old.summary,
            ...(old.kind === "shop" ? { items: old.items } : { eventId: old.eventId, ticketId: old.ticketId, qty: old.qty, attendee: old.attendee })
        };
        return confirm(from, s);
    }

    async function showOrders(from) {
        const orders = await db.recentOrders(from);
        if (!orders.length) return wa.text(from, "You have no orders yet. Type *menu* to start.");
        const icon = { PAID: "✅", PENDING: "⏳", FAILED: "❌" };
        return wa.text(from, "*Your recent orders*\n\n" + orders.map(o =>
            `${icon[o.status] || ""} *${o.ref}* · ${money(o.total)} · ${o.status}\n${o.summary}`).join("\n\n"));
    }

    /* ---------- helpers ---------- */

    function receiptText(o) {
        const isEvent = o.kind === "event";
        const e = isEvent ? catalog.events.find(x => x.id === o.eventId) : null;
        const head = isEvent ? "🎟️ *You are registered!*" : "✅ *Payment received, thank you!*";
        let text = `${head}\n\n${o.summary}\n`;
        if (o.total > 0) text += `\n💰 Paid: *${money(o.paidAmount ?? o.total)}*`;
        if (o.receipt) text += `\n🧾 M-Pesa receipt: ${o.receipt}`;
        text += `\n🔖 Order ref: ${o.ref}`;
        if (e) text += `\n\n📅 ${niceDate(e.date)}${e.time ? ", " + e.time : ""}\n📍 ${e.venue}\n\n🎟️ Show this ticket code at the entrance: *${o.ref}*`;
        return text;
    }

    function cartItems(cart) {
        return cart.map(l => {
            const p = findProduct(l.productId);
            return p && { id: p.id, name: p.name, price: p.price, qty: l.qty };
        }).filter(Boolean);
    }

    function cartText(cart) {
        const items = cartItems(cart);
        const total = items.reduce((n, i) => n + i.price * i.qty, 0);
        return `🛒 *Your cart*\n\n${items.map(i => `▪️ ${i.qty} × ${i.name}: ${money(i.price * i.qty)}`).join("\n")}\n\n💰 *Total: ${money(total)}*`;
    }

    // Leaves the current step. The cart stays until it is paid for or emptied.
    function reset(s) {
        s.step = "idle";
        s.pending = null;
        s.checkout = null;
    }

    return { handleMessage, handleCallback, checkPending };
}
