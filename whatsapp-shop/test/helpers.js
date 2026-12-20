// Test helpers: an in-memory D1 database (node:sqlite) and fake WhatsApp / Safaricom servers.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import worker from "../src/index.js";

export function fakeD1() {
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
    const stmt = (sql, args = []) => ({
        bind: (...a) => stmt(sql, a),
        first: async () => db.prepare(sql).get(...args) ?? null,
        all: async () => ({ results: db.prepare(sql).all(...args) }),
        run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; }
    });
    return { prepare: (sql) => stmt(sql), raw: db };
}

export const USER = "254712345678";

export function harness(envOverrides = {}) {
    const env = {
        DB: fakeD1(),
        BUSINESS_NAME: "Test Shop",
        WHATSAPP_TOKEN: "watoken", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_VERIFY_TOKEN: "vt", WHATSAPP_APP_SECRET: "appsecret",
        MPESA_BASE_URL: "https://sandbox.safaricom.co.ke", MPESA_CONSUMER_KEY: "k", MPESA_CONSUMER_SECRET: "s",
        MPESA_SHORTCODE: "174379", MPESA_PASSKEY: "pk", CALLBACK_SECRET: "cbsecret", ADMIN_TOKEN: "admintoken",
        PUBLIC_URL: "https://shop.example.workers.dev",
        ...envOverrides
    };
    const sent = [];          // WhatsApp messages the Worker sent
    const pushes = [];        // STK push bodies sent to Safaricom
    const queryAnswers = {};  // checkoutRequestId -> { ResultCode, ResultDesc } (missing = still processing)
    let stkCount = 0;

    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
        const url = String(input);
        if (url.startsWith("https://graph.facebook.com/")) {
            const body = JSON.parse(init.body);
            const i = body.interactive;
            sent.push({
                to: body.to,
                text: body.text ? body.text.body : body.image ? body.image.caption : i.body.text,
                image: body.image ? body.image.link : i && i.header && i.header.image ? i.header.image.link : undefined,
                ids: !i || i.type === "flow" ? [] : i.type === "button" ? i.action.buttons.map(b => b.reply.id)
                    : i.type === "product_list" ? i.action.sections[0].product_items.map(p => p.product_retailer_id)
                    : i.action.sections[0].rows.map(r => r.id),
                catalogId: i && i.action && i.action.catalog_id,
                flowId: i && i.type === "flow" ? i.action.parameters.flow_id : undefined
            });
            return new Response("{}");
        }
        if (url.includes("/oauth/v1/generate")) return new Response(JSON.stringify({ access_token: "tok", expires_in: "3599" }));
        if (url.endsWith("/mpesa/stkpush/v1/processrequest")) {
            pushes.push(JSON.parse(init.body));
            return new Response(JSON.stringify({ ResponseCode: "0", CheckoutRequestID: "ws_CO_" + (++stkCount), MerchantRequestID: "m" }));
        }
        if (url.endsWith("/mpesa/stkpushquery/v1/query")) {
            const a = queryAnswers[JSON.parse(init.body).CheckoutRequestID];
            return a ? new Response(JSON.stringify(a))
                : new Response(JSON.stringify({ errorCode: "500.001.1001", errorMessage: "The transaction is being processed" }), { status: 500 });
        }
        throw new Error("Unexpected fetch " + url);
    };

    async function call(request) {
        const waits = [];
        const ctx = { waitUntil: (p) => waits.push(p) };
        const res = await worker.fetch(request, env, ctx);
        // Work can schedule more work; wait until all of it is done.
        for (let done = 0; done < waits.length; done++) await waits[done];
        return res;
    }

    let n = 0;
    async function say(input) {
        const msg = typeof input === "string"
            ? { from: USER, id: "wamid." + (++n), type: "text", text: { body: input } }
            : input.flow ? { from: USER, id: "wamid." + (++n), type: "interactive", interactive: { type: "nfm_reply",
                nfm_reply: { name: "flow", body: "Sent", response_json: JSON.stringify({ flow_token: "order", ...input.flow }) } } }
            : input.order ? { from: USER, id: "wamid." + (++n), type: "order", order: { catalog_id: "cat1",
                product_items: input.order.map(([id, quantity]) => ({ product_retailer_id: id, quantity, item_price: 1, currency: "KES" })) } }
            : { from: USER, id: "wamid." + (++n), type: "interactive", interactive: { type: "button_reply", button_reply: { id: input.id, title: "x" } } };
        const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages",
            value: { contacts: [{ wa_id: USER, profile: { name: "Jane Wanjiru" } }], messages: [msg] } }] }] });
        const sig = "sha256=" + createHmac("sha256", "appsecret").update(body).digest("hex");
        const before = sent.length;
        const res = await call(new Request("https://shop.example.workers.dev/webhook", {
            method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body }));
        if (res.status !== 200) throw new Error("webhook status " + res.status);
        return sent.slice(before);
    }

    async function callback(checkoutRequestId, resultCode, { amount, receipt = "TLK1234ABC", key = "cbsecret" } = {}) {
        const before = sent.length;
        const res = await call(new Request(`https://shop.example.workers.dev/mpesa/callback?key=${key}`, {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ Body: { stkCallback: {
                MerchantRequestID: "m", CheckoutRequestID: checkoutRequestId, ResultCode: resultCode,
                ResultDesc: resultCode === 0 ? "The service request is processed successfully." : "Request cancelled by user",
                ...(resultCode === 0 ? { CallbackMetadata: { Item: [
                    { Name: "Amount", Value: amount }, { Name: "MpesaReceiptNumber", Value: receipt },
                    { Name: "TransactionDate", Value: 20261220120000 }, { Name: "PhoneNumber", Value: Number(USER) }] } } : {})
            } } })
        }));
        return { res, msgs: sent.slice(before) };
    }

    async function cron() {
        const before = sent.length;
        const waits = [];
        await worker.scheduled({}, env, { waitUntil: (p) => waits.push(p) });
        await Promise.all(waits);
        return sent.slice(before);
    }

    const orders = () => env.DB.raw.prepare("SELECT * FROM orders ORDER BY created_at").all();
    const restore = () => { globalThis.fetch = realFetch; };
    return { env, say, callback, cron, call, sent, pushes, queryAnswers, orders, restore };
}
