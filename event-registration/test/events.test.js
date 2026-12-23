import test from "node:test";
import assert from "node:assert/strict";
import { harness, USER, SITE } from "./helpers.js";
import catalog from "../src/events.js";
import { reminderTimes, kenyaTime } from "../src/schedule.js";

const last = (list) => list[list.length - 1];
const at = (text) => kenyaTime(text);

function scenario(name, start, fn) {
    test(name, async (t) => {
        t.mock.timers.enable({ apis: ["Date"], now: at(start) });
        const h = harness();
        try { await fn(h, (when) => t.mock.timers.setTime(at(when)), t); } finally { h.restore(); }
    });
}

scenario("free event: register from the menu and get a QR ticket", "2026-12-23 10:00", async (h) => {
    assert.deepEqual(last(await h.say("hi")).ids, ["EVENTS", "TICKETS"]);
    assert.deepEqual(last(await h.say({ id: "EVENTS" })).ids, ["EVT:free", "EVT:paid"]);
    const e = last(await h.say({ id: "EVT:free" }));
    assert.match(e.text, /Tuesday 12 January 2027[\s\S]*6:00 PM - 8:30 PM[\s\S]*3 left/);
    assert.doesNotMatch(e.text, /zoom/, "the link is only for people with a ticket");
    const ticket = last(await h.registerFree());
    const r = h.rows()[0];
    assert.equal(ticket.image, `${SITE}/qr/${r.token}.png`);
    assert.match(ticket.text, /You are registered/);
    assert.match(ticket.text, /zoom\.example/);
    assert.equal(h.pushes.length, 0);
    const { res } = await h.call(`/qr/${r.token}.png`);
    assert.equal(res.headers.get("content-type"), "image/png");
    const png = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual([png[24], png[25]], [8, 2], "8-bit RGB, the only kind of PNG WhatsApp takes besides RGBA");
});

scenario("poster link opens the event directly", "2026-12-23 10:00", async (h) => {
    assert.match(last(await h.say("Register paid")).text, /Paid summit/);
    assert.deepEqual(last(await h.say("Register nonsense")).ids, ["EVENTS", "TICKETS"]);
});

scenario("paid event: M-Pesa prompt, ticket only after Safaricom confirms", "2026-12-23 10:00", async (h) => {
    assert.match(last(await h.startPaid(USER, 3)).text, /Total: KES 30[\s\S]*0712345678/);
    await h.say({ id: "PAY" });
    assert.equal(h.pushes[0].Amount, 30);
    assert.equal(h.pushes[0].PhoneNumber, USER);
    assert.equal(h.pushes[0].CallBackURL, SITE + "/mpesa/callback?key=cbsecret");

    assert.equal((await h.callback("ws_1", 0, { key: "wrong" })).length, 0);
    assert.equal((await h.callback("ws_1", 0)).length, 0, "Safaricom has not confirmed");
    assert.equal(h.rows()[0].status, "PENDING");
    const token = h.rows()[0].token;
    assert.equal((await h.call(`/qr/${token}.png`)).res.status, 404, "no QR before payment");

    h.answers.ws_1 = 0;
    const msgs = await h.callback("ws_1", 0);
    assert.match(msgs[0].text, /M-Pesa receipt: TLK123[\s\S]*lets in 3 people/);
    assert.equal((await h.callback("ws_1", 0)).length, 0, "a repeat changes nothing");
});

scenario("Airtel WhatsApp number is asked for an M-Pesa number", "2026-12-23 10:00", async (h) => {
    const airtel = "254733111222";
    const r = last(await h.startPaid(airtel));
    assert.deepEqual(r.ids, []);
    assert.match(r.text, /M-Pesa \(Safaricom\) number/);
    await h.say("0722 000 111", airtel);
    assert.equal(h.pushes[0].PartyA, "254722000111");
    h.answers.ws_1 = 0;
    assert.equal((await h.callback("ws_1", 0))[0].to, airtel, "the ticket goes to the WhatsApp number");
});

scenario("failed payment can be retried; late payment still gets a ticket", "2026-12-23 10:00", async (h, setTime) => {
    await h.startPaid(); await h.say({ id: "PAY" });
    const failed = last(await h.callback("ws_1", 1032));
    assert.match(failed.text, /cancelled/);
    await h.say({ id: failed.ids[0] });
    await h.say({ id: "PAY" });
    assert.equal(h.pushes.length, 2);
    setTime("2026-12-23 10:11");
    assert.match(last(await h.cron()).text, /timed out/);
    h.answers.ws_2 = 0;
    assert.match(last(await h.callback("ws_2", 0)).text, /You are registered/);
});

scenario("lost Safaricom message: the check every minute confirms the payment", "2026-12-23 10:00", async (h, setTime) => {
    await h.startPaid(); await h.say({ id: "PAY" });
    h.answers.ws_1 = 0;
    setTime("2026-12-23 10:02");
    assert.match(last(await h.cron()).text, /You are registered/);
});

scenario("an event never goes over its limit", "2026-12-23 10:00", async (h) => {
    await h.say({ id: "TKT:free:rsvp" });
    assert.match(last(await h.say("4")).text, /Only 3 left/);
    // Two people both ask for 2 of the last 3 places before either finishes.
    const other = "254700000001";
    for (const u of [USER, other]) { await h.say({ id: "TKT:free:rsvp" }, u); await h.say("2", u); }
    assert.match(last(await h.say("First Person")).text, /registered/);
    assert.match(last(await h.say("Second Person", other)).text, /just taken/);
});

scenario("reminders: several times, template after 24 hours, never twice", "2026-12-23 10:00", async (h, setTime) => {
    await h.registerFree();
    const code = h.rows()[0].code;
    assert.equal((await h.cron()).length, 0);
    setTime("2027-01-05 17:59"); assert.equal((await h.cron()).length, 0);

    setTime("2027-01-05 18:00");
    let m = await h.cron();
    assert.equal(m.length, 1);
    assert.equal(m[0].type, "template");
    assert.deepEqual(m[0].template.components[0].parameters.map(p => p.text),
        ["Jane Wanjiru", "Free workshop", "Tuesday 12 January 2027 (in 7 days)", "6:00 PM - 8:30 PM", "Online", code]);
    assert.equal(m[0].template.components[1].parameters[0].payload, "T:" + code);
    assert.equal((await h.cron()).length, 0);

    // Tapping the template's button brings the QR ticket, only for its owner.
    const tap = (from) => h.webhook({ messages: [{ from, id: "tap" + from, type: "button", button: { payload: "T:" + code, text: "Show my QR ticket" } }] });
    setTime("2027-01-11 12:00");
    assert.match((await tap(USER)).msgs[0].image, /\/qr\//);
    assert.match((await tap("254700000009")).msgs[0].text, /could not find/);

    setTime("2027-01-11 18:01");
    m = await h.cron();
    assert.equal(m[0].type, "image", "wrote within 24 hours, so the QR comes directly");
    assert.match(m[0].text, /tomorrow/);
    setTime("2027-01-12 15:00");
    m = await h.cron();
    assert.equal(m.length, 1);
    assert.match(JSON.stringify(m[0]), /today/);
    setTime("2027-01-12 18:00"); assert.equal((await h.cron()).length, 0);
});

scenario("reminders skip people who registered after they were due, or never paid", "2027-01-11 19:00", async (h, setTime) => {
    await h.registerFree();
    assert.equal((await h.cron()).length, 0, "the 1-day reminder was due an hour before registering");
    setTime("2027-01-12 15:01");
    assert.equal((await h.cron()).length, 1);

    setTime("2027-03-17 08:00");
    await h.startPaid(); await h.say({ id: "PAY" }); await h.callback("ws_1", 1032);
    setTime("2027-03-17 09:01");
    assert.equal((await h.cron()).length, 0);
});

scenario("failed reminders are tried 3 times, and late delivery failures count", "2026-12-23 10:00", async (h, setTime) => {
    await h.registerFree();
    h.failSend = () => "template not approved";
    setTime("2027-01-05 18:00"); await h.cron(); await h.cron();
    assert.equal(h.rows("reminders")[0].attempts, 1, "waits 10 minutes between tries");
    h.failSend = null;
    setTime("2027-01-05 18:11");
    const [m] = await h.cron();
    assert.equal(h.rows("reminders")[0].status, "SENT");
    await h.webhook({ statuses: [{ id: m.id, status: "failed", errors: [{ code: 131026, title: "Undeliverable" }] }] });
    assert.match(h.rows("reminders")[0].error, /131026/);
    setTime("2027-01-05 18:22"); assert.equal((await h.cron()).length, 1);
    await h.webhook({ statuses: [{ id: last(h.sent).id, status: "failed", errors: [] }] });
    setTime("2027-01-05 18:33"); assert.equal((await h.cron()).length, 0);
});

scenario("many attendees: sent in batches, each person once", "2026-12-23 10:00", async (h, setTime) => {
    for (let i = 0; i < 45; i++) {
        const u = "2547000001" + String(i).padStart(2, "0");
        await h.startPaid(u); await h.say({ id: "PAY" }, u);
        h.answers["ws_" + (i + 1)] = 0; await h.callback("ws_" + (i + 1), 0);
    }
    setTime("2027-03-17 09:00");
    const runs = [await h.cron(), await h.cron(), await h.cron(), await h.cron()];
    assert.deepEqual(runs.map(r => r.length), [12, 12, 12, 9]);
    assert.equal(new Set(runs.flat().map(m => m.to)).size, 45);
});

test("reminder times stay out of the night", () => {
    const due = (starts, reminders) => reminderTimes({ starts, reminders }).map(r => r.due);
    assert.deepEqual(due("2027-02-20 08:30", ["3h", "1d"]), [at("2027-02-19 08:30"), at("2027-02-20 07:00")]);
    assert.deepEqual(due("2027-02-20 22:00", ["1d"]), [at("2027-02-19 20:00")]);
    assert.deepEqual(due("2027-02-20 07:30", ["1h"]), [at("2027-02-20 06:30")]);
    assert.throws(() => due("2027-02-20 08:30", ["1 day"]), /Bad reminder/);
});

scenario("moving an event sends its reminders again for the new date", "2026-12-23 10:00", async (h, setTime, t) => {
    await h.registerFree();
    setTime("2027-01-05 18:00"); await h.cron();
    const e = catalog.events[0], old = e.starts;
    e.starts = "2027-01-20 18:00"; t.after(() => { e.starts = old; });
    setTime("2027-01-13 18:00"); assert.equal((await h.cron()).length, 1);
});

scenario("door: only staff can check in, and a ticket works once per person", "2026-12-23 10:00", async (h, setTime) => {
    await h.registerFree(USER, 2, "<b>Jane</b>");
    const { token, code } = h.rows()[0];
    const body = (n) => ({ method: "POST", body: new URLSearchParams({ n: String(n) }) });
    const html = async (r) => (await r).res.text();

    assert.doesNotMatch(await html(h.call(`/t/${token}`)), /Check in|<b>Jane/);
    assert.equal((await h.call(`/t/${token}`, body(1))).res.status, 303);
    assert.equal(h.rows()[0].admitted, 0);
    assert.equal((await h.login("nope")).status, 401);

    const res = await h.login("doorpass", "/t/" + token);
    assert.equal(res.headers.get("location"), "/t/" + token);
    assert.equal((await h.login("doorpass", "https://evil.example")).headers.get("location"), "/staff");
    const cookie = res.headers.get("set-cookie").split(";")[0];
    const staff = (path, init = {}) => h.call(path, { ...init, headers: { cookie } });

    assert.match(await html(staff(`/t/${token}`)), /this event is on Tuesday 12 January/);
    assert.match(await html(staff(`/t/${token}`, body(1))), /Checked in 1\. 1 still to come/);
    assert.match(await html(staff(`/t/${token}`, body(2))), /1 to let in|event is on/);
    assert.match(await html(staff(`/t/${token}`, body(1))), /All in/);
    assert.match(await html(staff(`/t/${token}`)), /Already used/);
    assert.equal((await staff(`/staff/find?code=${code.toLowerCase()}`)).res.headers.get("location"), "/t/" + token);
    assert.match(await html(staff(`/t/${"0".repeat(32)}`)), /Not a valid ticket/);

    // Door staff see no attendee list; the admin does. A door cookie can't be turned into an admin one.
    assert.equal((await staff("/staff/events/free.csv")).res.status, 303);
    assert.match(await html(h.call("/staff/events/free", { headers: { cookie: cookie.replace("door", "admin") } })), /Staff sign in/);
    const admin = (await h.login("adminpass")).headers.get("set-cookie").split(";")[0];
    assert.match(await html(h.call("/staff/events/free.csv", { headers: { cookie: admin } })), /Free RSVP,2,2,2,254712345678/);
    assert.match(await html(h.call("/staff", { headers: { cookie: admin } })), /wa\.me\/254739685458\?text=Register%20free/);
    setTime("2026-12-24 10:00");
    assert.match(await html(staff("/staff")), /Staff sign in/, "sign-in runs out");
});

scenario("password guessing is limited", "2026-12-23 10:00", async (h) => {
    for (let i = 0; i < 10; i++) await h.login("guess" + i);
    assert.match(await (await h.login("adminpass")).text(), /Too many tries/);
});

scenario("setup buttons connect only this number and submit the template", "2026-12-23 10:00", async (h) => {
    const cookie = (await h.login("adminpass")).headers.get("set-cookie").split(";")[0];
    const post = async (what) => (await h.call("/staff/setup/" + what, { method: "POST", headers: { cookie } })).res.text();
    assert.match(await (await h.call("/staff", { headers: { cookie } })).res.text(), /\+1 555 0100, not connected yet/);
    assert.match(await post("connect"), /\+1 555 0100, connected[\s\S]*Disconnect the WhatsApp number/);
    const set = h.graphCalls.find(c => c.url.endsWith("/123"));
    assert.equal(set.body.webhook_configuration.override_callback_uri, SITE + "/webhook");
    assert.match(await post("disconnect"), /not connected yet/);
    assert.equal(h.graphCalls.filter(c => c.url.endsWith("/123") && c.body).at(-1).body.webhook_configuration.override_callback_uri, "");
    await post("template");
    const t = h.graphCalls.find(c => c.body && c.body.category);
    assert.equal(t.body.category, "UTILITY");
    assert.equal(t.body.components[0].example.body_text[0].length, t.body.components[0].text.match(/\{\{\d\}\}/g).length);
});

scenario("webhook: bad signatures, other numbers and repeats are ignored; usernames work", "2026-12-23 10:00", async (h) => {
    assert.equal((await h.call("/webhook", { method: "POST", body: "{}" })).res.status, 401);
    const hi = { from: USER, id: "same", type: "text", text: { body: "hi" } };
    assert.equal((await h.webhook({ metadata: { phone_number_id: "999" }, messages: [hi] })).msgs.length, 0);
    assert.equal((await h.webhook({ messages: [hi] })).msgs.length, 1);
    assert.equal((await h.webhook({ messages: [hi] })).msgs.length, 0);
    const [m] = (await h.webhook({ messages: [{ from_user_id: "KE.1349", id: "u1", type: "text", text: { body: "hi" } }] })).msgs;
    assert.equal(m.recipient, "KE.1349");
    assert.equal(m.to, undefined);
});

scenario("ticket picture that WhatsApp can't deliver is sent again as a link", "2026-12-23 10:00", async (h) => {
    const ticket = last(await h.registerFree());
    const fail = { statuses: [{ id: ticket.id, status: "failed", errors: [{ code: 131053, title: "Media upload error" }] }] };
    const { msgs } = await h.webhook(fail);
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].type, "text");
    assert.ok(msgs[0].text.includes(`${SITE}/t/${h.rows()[0].token}`));
});

scenario("a team ticket takes one place but lets in the whole team", "2027-03-18 08:00", async (h) => {
    await h.say({ id: "TKT:paid:team" }); await h.say("1");
    assert.match(last(await h.say("Team Jane")).text, /lets in 5 people/);
    const cookie = (await h.login("doorpass")).headers.get("set-cookie").split(";")[0];
    const { res } = await h.call(`/t/${h.rows()[0].token}`, { headers: { cookie } });
    assert.match(await res.text(), /Valid: 5 to let in/);
});

scenario("an empty new database gets its tables by itself", "2026-12-23 10:00", async (h) => {
    for (const { name } of h.env.DB.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) h.env.DB.raw.exec(`DROP TABLE ${name}`);
    assert.equal((await h.say("hi")).length, 1);
});

scenario("staff page shows why messages get no answer", "2026-12-23 10:00", async (h) => {
    const cookie = (await h.login("adminpass")).headers.get("set-cookie").split(";")[0];
    const staff = async () => (await h.call("/staff", { headers: { cookie } })).res.text();
    assert.match(await staff(), /App secret: <b>correct<\/b>[\s\S]*Last message received: <b>none yet/);
    h.env.WHATSAPP_APP_SECRET = "other";
    await h.say("hi").catch(() => {});
    assert.match(await staff(), /App secret: <b>WRONG[\s\S]*Last problem[\s\S]*WHATSAPP_APP_SECRET doesn&#39;t match/);
    h.env.WHATSAPP_APP_SECRET = "appsecret";
    h.failSend = () => "no such recipient";
    await h.say("hi");
    assert.match(await staff(), /Last message received: <b>23 Dec 2026[\s\S]*no such recipient/);
});
