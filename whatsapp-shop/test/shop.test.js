import test from "node:test";
import assert from "node:assert/strict";
import { harness, USER } from "./helpers.js";
import { normalizePhone, timestamp, parseCallback } from "../src/mpesa.js";
import { parseIncoming } from "../src/whatsapp.js";

const last = (msgs) => msgs[msgs.length - 1];

test("shop: browse, cart, pay, callback confirmed by Safaricom, receipt", async () => {
    const h = harness();
    try {
        let r = last(await h.say("hi"));
        assert.match(r.text, /Hi Jane! Welcome to Test Shop/);
        assert.deepEqual(r.ids, ["SHOP", "EVENTS", "ORDERS"]);
        assert.equal(r.image, "https://shop.example.workers.dev/images/logo.jpg");

        r = last(await h.say({ id: "SHOP" }));
        assert.ok(r.ids.includes("PROD:prod-workbook-pdf"));

        await h.say({ id: "PROD:prod-workbook-pdf" });
        r = last(await h.say("2"));
        assert.match(r.text, /Added 2 × Speaking workbook \(PDF\)/);
        assert.match(r.text, /Total: KES 20/);

        await h.say({ id: "PROD:prod-book-signed" });
        r = last(await h.say({ id: "QTY:1" }));
        assert.match(r.text, /Total: KES 30/);

        r = last(await h.say("menu"));
        assert.match(r.text, /\*3 item\(s\)\* in your cart/);
        assert.deepEqual(r.ids, ["SHOP", "EVENTS", "CART"]);

        r = last(await h.say({ id: "CHECKOUT" }));
        assert.match(r.text, /Pay with M-Pesa number \*0712345678\*\?/);
        r = last(await h.say({ id: "PAY" }));
        assert.match(r.text, /We sent an M-Pesa prompt to \*0712345678\* for \*KES 30\*/);

        const push = h.pushes[0];
        assert.equal(push.Amount, 10 * 3);
        assert.equal(push.PartyA, USER);
        assert.equal(push.CallBackURL, "https://shop.example.workers.dev/mpesa/callback?key=cbsecret");
        assert.equal(Buffer.from(push.Password, "base64").toString(), "174379pk" + push.Timestamp);

        // Callback says paid, but Safaricom hasn't confirmed: stays pending, nothing sent.
        let cb = await h.callback("ws_CO_1", 0, { amount: 30 });
        assert.deepEqual(await cb.res.json(), { ResultCode: 0, ResultDesc: "Accepted" });
        assert.equal(cb.msgs.length, 0);
        assert.equal(h.orders()[0].status, "PENDING");

        // Safaricom confirms; the retried callback marks it paid.
        h.queryAnswers["ws_CO_1"] = { ResultCode: "0", ResultDesc: "ok" };
        cb = await h.callback("ws_CO_1", 0, { amount: 30 });
        assert.match(cb.msgs[0].text, /Payment received/);
        assert.match(cb.msgs[0].text, /M-Pesa receipt: TLK1234ABC/);
        assert.equal(h.orders()[0].status, "PAID");
        assert.deepEqual(cb.msgs[1].ids, ["SHOP", "EVENTS", "DONE"]);
        assert.match(last(await h.say({ id: "DONE" })).text, /Thank you for shopping/);

        // Repeats change nothing.
        cb = await h.callback("ws_CO_1", 0, { amount: 30 });
        assert.equal(cb.msgs.length, 0);
        assert.equal((await h.cron()).length, 0);

        r = last(await h.say("menu"));
        assert.deepEqual(r.ids, ["SHOP", "EVENTS", "ORDERS"], "cart emptied after paying");
        r = last(await h.say({ id: "ORDERS" }));
        assert.match(r.text, new RegExp(h.orders()[0].ref + ".*PAID"));
    } finally { h.restore(); }
});

test("event: ticket types, attendee, other number, cancelled, retry, paid via scheduled check", async () => {
    const h = harness();
    try {
        await h.say("hi");
        let r = last(await h.say({ id: "EVENTS" }));
        assert.deepEqual(r.ids, ["EVT:evt-voice-workshop-2027", "EVT:evt-team-retreat-2027", "EVT:evt-leadership-summit-2027"]);

        let msgs = await h.say({ id: "EVT:evt-leadership-summit-2027" });
        assert.equal(msgs[0].image, "https://shop.example.workers.dev/images/logo.jpg");
        assert.match(msgs[0].text, /Early bird: KES 10 \(SOLD OUT\)/);
        assert.match(msgs[0].text, /Standard: KES 10 \(57 left\)/);
        assert.deepEqual(msgs[1].ids, ["TKT:evt-leadership-summit-2027|standard", "TKT:evt-leadership-summit-2027|vip"]);

        await h.say({ id: "TKT:evt-leadership-summit-2027|vip" });
        r = last(await h.say({ id: "QTY:2" }));
        assert.match(r.text, /What name/);
        r = last(await h.say("Brian  Otieno"));
        assert.match(r.text, /2 × Leadership Summit 2027 \(VIP\)\nName: Brian Otieno/);
        assert.match(r.text, /Total: KES 20/);

        await h.say({ id: "OTHERNUM" });
        r = last(await h.say("12345"));
        assert.match(r.text, /doesn't look like a Safaricom number/);
        r = last(await h.say("0110 123 456"));
        assert.match(r.text, /prompt to \*0110123456\*/);
        assert.equal(h.pushes[0].PartyA, "254110123456");

        // Seats are held while paying (30 - 22 - 2 = 6)
        msgs = await h.say({ id: "EVT:evt-leadership-summit-2027" });
        assert.match(msgs[0].text, /VIP: KES 10 \(6 left\)/);

        let cb = await h.callback("ws_CO_1", 1032);
        assert.match(cb.msgs[0].text, /did not go through.\n\nYou cancelled the M-Pesa prompt/);
        const ref = h.orders()[0].ref;

        r = last(await h.say({ id: `RETRY:${ref}` }));
        assert.match(r.text, /Pay with M-Pesa number \*0712345678\*/);
        await h.say({ id: "PAY" });

        // No callback arrives; the minute check asks Safaricom and finishes the order.
        h.env.DB.raw.prepare("UPDATE orders SET created_at = ? WHERE checkout_request_id = 'ws_CO_2'")
            .run(new Date(Date.now() - 60000).toISOString());
        assert.equal((await h.cron()).length, 0, "still processing: nothing sent");
        h.queryAnswers["ws_CO_2"] = { ResultCode: "0", ResultDesc: "ok" };
        msgs = await h.cron();
        assert.match(msgs[0].text, /You are registered!/);
        assert.match(msgs[0].text, /Show this ticket code at the entrance: \*[0-9A-F]{8}\*/);
        assert.match(msgs[0].text, /18 Mar 2027, 9:00 AM - 1:00 PM\n📍 Sarit Centre, Nairobi/);
    } finally { h.restore(); }
});

test("free registration needs no payment; sold-out tickets are refused", async () => {
    const h = harness();
    try {
        await h.say("hi");
        let msgs = await h.say({ id: "EVT:evt-voice-workshop-2027" });
        assert.deepEqual(last(msgs).ids, ["TKT:evt-voice-workshop-2027|rsvp", "EVENTS"]);
        await h.say({ id: "TKT:evt-voice-workshop-2027|rsvp" });
        await h.say("1");
        const r = last(await h.say("Faith Mwende"));
        assert.match(r.text, /You are registered!/);
        assert.equal(h.pushes.length, 0);
        assert.equal(h.orders()[0].status, "PAID");

        await h.say({ id: "TKT:evt-team-retreat-2027|team" });
        const r2 = last(await h.say("9"));
        assert.match(r2.text, /Only 5 seat\(s\) left/);
    } finally { h.restore(); }
});

test("a payment nobody answers is closed after 10 minutes", async () => {
    const h = harness();
    try {
        await h.say({ id: "PROD:prod-workbook-pdf" });
        await h.say("1");
        await h.say({ id: "CHECKOUT" });
        await h.say({ id: "PAY" });
        h.env.DB.raw.prepare("UPDATE orders SET created_at = ?").run(new Date(Date.now() - 11 * 60000).toISOString());
        const msgs = await h.cron();
        assert.match(msgs[0].text, /could not reach your phone, or the prompt timed out/);
        assert.equal(h.orders()[0].status, "FAILED");
    } finally { h.restore(); }
});

test("security: signatures, verify token, callback key, admin, duplicates", async () => {
    const h = harness();
    try {
        let res = await h.call(new Request("https://x/webhook", { method: "POST", headers: { "x-hub-signature-256": "sha256=00" }, body: "{}" }));
        assert.equal(res.status, 401);
        res = await h.call(new Request("https://x/webhook?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=42"));
        assert.equal(await res.text(), "42");
        res = await h.call(new Request("https://x/webhook?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42"));
        assert.equal(res.status, 403);

        // A faked callback with the wrong key is ignored.
        await h.say({ id: "PROD:prod-workbook-pdf" }); await h.say("1"); await h.say({ id: "CHECKOUT" }); await h.say({ id: "PAY" });
        h.queryAnswers["ws_CO_1"] = { ResultCode: "0", ResultDesc: "ok" };
        const cb = await h.callback("ws_CO_1", 0, { amount: 10, key: "wrong" });
        assert.equal(cb.msgs.length, 0);
        assert.equal(h.orders()[0].status, "PENDING");

        res = await h.call(new Request("https://x/admin/orders"));
        assert.equal(res.status, 401);
        res = await h.call(new Request("https://x/admin/orders?status=PENDING", { headers: { authorization: "Bearer admintoken" } }));
        assert.equal((await res.json()).count, 1);
        res = await h.call(new Request("https://x/admin/orders?format=csv", { headers: { authorization: "Bearer admintoken" } }));
        assert.match(await res.text(), /^ref,createdAt,status/);

        // The same WhatsApp message delivered twice is handled once.
        const { createHmac } = await import("node:crypto");
        const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: "dup1", from: USER, type: "text", text: { body: "hi" } }] } }] }] });
        const sig = "sha256=" + createHmac("sha256", "appsecret").update(body).digest("hex");
        const before = h.sent.length;
        for (let i = 0; i < 2; i++) {
            await h.call(new Request("https://x/webhook", { method: "POST", headers: { "x-hub-signature-256": sig }, body }));
        }
        assert.equal(h.sent.length - before, 1);
    } finally { h.restore(); }
});

test("status check: 'still under processing' (4999) keeps the order pending", async () => {
    const h = harness();
    try {
        await h.say({ id: "PROD:prod-workbook-pdf" }); await h.say("1"); await h.say({ id: "CHECKOUT" }); await h.say({ id: "PAY" });
        const ref = h.orders()[0].ref;
        h.queryAnswers["ws_CO_1"] = { ResultCode: "4999", ResultDesc: "The transaction is still under processing" };
        const r = last(await h.say({ id: `STATUS:${ref}` }));
        assert.match(r.text, /Still waiting/);
        assert.equal(h.orders()[0].status, "PENDING");
        h.queryAnswers["ws_CO_1"] = { ResultCode: "0", ResultDesc: "ok" };
        const msgs = await h.say({ id: `STATUS:${ref}` });
        assert.match(msgs[0].text, /Payment received/);
    } finally { h.restore(); }
});

test("WhatsApp catalogue: product cards, order uses our prices", async () => {
    const h = harness({ WHATSAPP_CATALOG_ID: "cat1" });
    try {
        let r = last(await h.say({ id: "SHOP" }));
        assert.equal(r.catalogId, "cat1");
        assert.ok(r.ids.includes("prod-workbook-pdf"));
        r = last(await h.say({ order: [["prod-workbook-pdf", 2], ["prod-book-signed", 1], ["unknown", 5]] }));
        assert.match(r.text, /Order summary/);
        assert.match(r.text, /2 × Speaking workbook \(PDF\)/);
        assert.match(r.text, /Total: KES 30/);
        r = last(await h.say({ id: "PAY" }));
        assert.match(r.text, /We sent an M-Pesa prompt/);
        assert.equal(h.pushes[0].Amount, 30);
    } finally { h.restore(); }
});

test("Order now form (WhatsApp Flow): item, ticket, phone, our prices", async () => {
    const h = harness({ WHATSAPP_FLOW_ID: "flow1" });
    try {
        let msgs = await h.say("hi");
        assert.equal(msgs[0].flowId, "flow1");
        assert.match(msgs[0].text, /Order now/);
        assert.deepEqual(msgs[1].ids, ["SHOP", "EVENTS", "ORDERS"]);

        let r = last(await h.say({ flow: { item: "P:prod-workbook-pdf", qty: "3", phone: "" } }));
        assert.match(r.text, /We sent an M-Pesa prompt to \*0712345678\* for \*KES 30\*/);
        assert.equal(h.pushes[0].Amount, 30);

        r = last(await h.say({ flow: { item: "T:evt-leadership-summit-2027|vip", qty: "2", phone: "0110123456", attendee: "Ann" } }));
        assert.match(r.text, /prompt to \*0110123456\* for \*KES 20\*/);
        assert.match(h.orders()[1].summary, /Name: Ann/);

        r = last(await h.say({ flow: { item: "T:evt-leadership-summit-2027|early", qty: "1" } }));
        assert.match(r.text, /sold out/);
        r = last(await h.say({ flow: { item: "T:evt-voice-workshop-2027|rsvp", qty: "1" } }));
        assert.match(r.text, /registered/);
        r = last(await h.say({ flow: { item: "P:nope", qty: "1" } }));
        assert.match(r.text, /no longer available/);
        r = last(await h.say({ flow: { item: "P:prod-workbook-pdf", qty: "0" } }));
        assert.match(r.text, /quantity/);
    } finally { h.restore(); }
});

test("mock mode pays by itself", async () => {
    const h = harness({ MPESA_MOCK: "true" });
    try {
        await h.say({ id: "PROD:prod-workbook-pdf" }); await h.say("1"); await h.say({ id: "CHECKOUT" });
        const msgs = await h.say({ id: "PAY" });
        assert.match(msgs[0].text, /We sent an M-Pesa prompt/);
        assert.match(msgs[1].text, /Payment received/);
        assert.equal(h.pushes.length, 0);
    } finally { h.restore(); }
});

test("helpers", () => {
    assert.equal(normalizePhone("0712345678"), "254712345678");
    assert.equal(normalizePhone("+254 110 123 456"), "254110123456");
    assert.equal(normalizePhone("14155550100"), null);
    assert.equal(timestamp(new Date("2026-12-20T09:05:07Z")), "20261220120507");
    assert.equal(parseCallback({ Body: { stkCallback: { CheckoutRequestID: "c", ResultCode: 0,
        CallbackMetadata: { Item: [{ Name: "MpesaReceiptNumber", Value: "R1" }] } } } }).receipt, "R1");
    assert.equal(parseIncoming({ entry: [{ changes: [{ value: { messages: [{ id: "a", from: "1", type: "interactive",
        interactive: { type: "list_reply", list_reply: { id: "PROD:x", title: "X" } } }] } }] }] })[0].replyId, "PROD:x");
});

test("privacy page", async () => {
    const h = harness();
    try {
        const res = await h.call(new Request("https://x/privacy"));
        assert.equal(res.status, 200);
        assert.match(await res.text(), /Test Shop WhatsApp Shop: privacy policy/);
    } finally { h.restore(); }
});

test("guessing the admin token is limited, on a database made before the limit existed", async () => {
    const h = harness();
    h.env.DB.raw.exec("DROP TABLE login_attempts");
    const ask = (token, ip) => h.call(new Request("https://x/admin/orders", { headers: { authorization: "Bearer " + token, "cf-connecting-ip": ip } }));
    for (let i = 0; i < 10; i++) assert.equal((await ask("guess" + i, "1.1.1.1")).status, 401);
    assert.equal((await ask("admintoken", "1.1.1.1")).status, 429);
    assert.equal((await ask("admintoken", "2.2.2.2")).status, 200);
});

test("payment messages are refused when CALLBACK_SECRET is not set", async () => {
    const h = harness({ CALLBACK_SECRET: "" });
    let touched = false;
    const prepare = h.env.DB.prepare;
    h.env.DB.prepare = (sql) => { touched = true; return prepare(sql); };
    const res = await h.call(new Request("https://x/mpesa/callback", { method: "POST",
        body: JSON.stringify({ Body: { stkCallback: { CheckoutRequestID: "ws_CO_1", ResultCode: 1032, ResultDesc: "Cancelled" } } }) }));
    assert.equal(res.status, 200);
    assert.equal(touched, false);
});
