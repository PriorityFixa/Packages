// Test helpers: an in-memory D1 database, a fixed set of events, and fake WhatsApp / Safaricom servers.
import { DatabaseSync } from "node:sqlite";
import { createHmac } from "node:crypto";
import schema from "../src/schema.js";
import catalog from "../src/events.js";
import worker from "../src/index.js";

// The tests use their own events, so editing src/events.js never breaks them.
catalog.reminders = ["7d", "1d", "3h"];
catalog.events = [
    { id: "free", title: "Free workshop", starts: "2027-01-12 18:00", ends: "2027-01-12 20:30", venue: "Online", link: "https://zoom.example/abc",
      tickets: [{ id: "rsvp", name: "Free RSVP", price: 0, capacity: 5, sold: 2 }] },
    { id: "paid", title: "Paid summit", starts: "2027-03-18 09:00", ends: "2027-03-18 13:00", venue: "Sarit Centre",
      tickets: [{ id: "std", name: "Standard", price: 10, capacity: 100 }, { id: "gone", name: "Early", price: 5, capacity: 5, sold: 5 },
                { id: "team", name: "Team of five", price: 0, capacity: 2, admits: 5 }] }
];

export function fakeD1() {
    const db = new DatabaseSync(":memory:");
    for (const sql of schema) db.exec(sql);
    const stmt = (sql, args = []) => ({
        bind: (...a) => stmt(sql, a),
        first: async () => db.prepare(sql).get(...args) ?? null,
        all: async () => ({ results: db.prepare(sql).all(...args) }),
        run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } })
    });
    return { prepare: (sql) => stmt(sql), batch: (list) => Promise.all(list.map(s => s.run())), raw: db };
}

export const USER = "254712345678";
export const SITE = "https://events.example.dev";

export function harness() {
    const env = {
        DB: fakeD1(), BUSINESS_NAME: "Test", PUBLIC_URL: SITE, WHATSAPP_NUMBER: "254739685458",
        WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_WABA_ID: "waba", WHATSAPP_VERIFY_TOKEN: "vt", WHATSAPP_APP_SECRET: "appsecret",
        MPESA_CONSUMER_KEY: "k", MPESA_CONSUMER_SECRET: "s", MPESA_SHORTCODE: "174379", MPESA_PASSKEY: "pk",
        CALLBACK_SECRET: "cbsecret", ADMIN_PASSWORD: "adminpass", DOOR_PASSWORD: "doorpass"
    };
    const h = { env, sent: [], pushes: [], graphCalls: [], answers: {}, failSend: null };
    let pushCount = 0, messageCount = 0, outCount = 0;
    const realFetch = globalThis.fetch;

    globalThis.fetch = async (input, init = {}) => {
        const url = String(input);
        if (url.startsWith("https://graph.facebook.com/")) {
            const body = init.body ? JSON.parse(init.body) : null;
            const proof = new URL(url).searchParams.get("appsecret_proof");
            if (proof && proof !== createHmac("sha256", "appsecret").update("t").digest("hex")) {
                return Response.json({ error: { message: "Invalid appsecret_proof provided in the API argument" } }, { status: 400 });
            }
            if (!url.endsWith("/123/messages")) { h.graphCalls.push({ url, body }); 
                if (url.endsWith("/123") && body) h.override = body.webhook_configuration.override_callback_uri;
                return Response.json({ success: true, status: "PENDING", data: [], display_phone_number: "+1 555 0100",
                    webhook_configuration: { application: "https://shop.example/webhook", ...(h.override ? { phone_number: h.override } : {}) } }); }
            const fail = h.failSend && h.failSend(body);
            if (fail) return new Response(fail, { status: 400 });
            const i = body.interactive;
            const id = "out." + (++outCount);
            h.sent.push({ id, to: body.to, recipient: body.recipient, type: body.type, template: body.template,
                text: body.text ? body.text.body : body.image ? body.image.caption : i ? i.body.text : "",
                image: body.image && body.image.link,
                ids: !i ? [] : i.type === "button" ? i.action.buttons.map(b => b.reply.id) : i.action.sections[0].rows.map(r => r.id) });
            return Response.json({ messages: [{ id }] });
        }
        if (url.includes("/oauth/v1/generate")) return Response.json({ access_token: "tok", expires_in: "3599" });
        if (url.endsWith("/processrequest")) { h.pushes.push(JSON.parse(init.body)); return Response.json({ ResponseCode: "0", CheckoutRequestID: "ws_" + (++pushCount) }); }
        if (url.endsWith("/stkpushquery/v1/query")) {
            const a = h.answers[JSON.parse(init.body).CheckoutRequestID];
            return a !== undefined ? Response.json({ ResultCode: String(a), ResultDesc: "x" }) : Response.json({ errorMessage: "processing" }, { status: 500 });
        }
        throw new Error("Unexpected fetch " + url);
    };

    const collect = async (work) => {
        const before = h.sent.length, waits = [];
        const res = await work({ waitUntil: (p) => waits.push(p) });
        for (let i = 0; i < waits.length; i++) await waits[i];
        return { res, msgs: h.sent.slice(before) };
    };
    h.call = (path, init) => collect(ctx => worker.fetch(new Request(SITE + path, { redirect: "manual", ...init }), env, ctx));
    h.webhook = (value) => {
        const body = JSON.stringify({ entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "123" }, ...value } }] }] });
        return h.call("/webhook", { method: "POST", body, headers: { "x-hub-signature-256": "sha256=" + createHmac("sha256", "appsecret").update(body).digest("hex") } });
    };
    // say("text"), say({ id: "BUTTON" }); resolves to the replies
    h.say = async (input, from = USER) => (await h.webhook({
        contacts: [{ wa_id: from, profile: { name: "Jane Wanjiru" } }],
        messages: [{ from, id: "in." + (++messageCount), ...(typeof input === "string" ? { type: "text", text: { body: input } }
            : { type: "interactive", interactive: { button_reply: { id: input.id } } }) }]
    })).msgs;
    h.callback = async (id, code, { key = "cbsecret", receipt = "TLK123" } = {}) => (await h.call("/mpesa/callback?key=" + key, { method: "POST",
        body: JSON.stringify({ Body: { stkCallback: { CheckoutRequestID: id, ResultCode: code, ResultDesc: "x",
            ...(code ? {} : { CallbackMetadata: { Item: [{ Name: "MpesaReceiptNumber", Value: receipt }] } }) } } }) })).msgs;
    h.cron = async () => (await collect(ctx => worker.scheduled({}, env, ctx))).msgs;
    h.login = async (password, next = "/staff") => (await h.call("/staff/login", { method: "POST", body: new URLSearchParams({ password, next }) })).res;
    h.rows = (table = "registrations") => env.DB.raw.prepare(`SELECT * FROM ${table}`).all();
    h.restore = () => { globalThis.fetch = realFetch; };

    h.registerFree = async (from = USER, qty = 1, name = "Jane Wanjiru") => {
        await h.say({ id: "TKT:free:rsvp" }, from); await h.say(String(qty), from);
        return h.say(name, from);
    };
    h.startPaid = async (from = USER, qty = 1) => {
        await h.say({ id: "TKT:paid:std" }, from); await h.say(String(qty), from);
        return h.say("Jane Wanjiru", from);
    };
    return h;
}
