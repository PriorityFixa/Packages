/* WhatsApp event registration (Cloudflare Worker). Setup: README.md

   Public:   GET /   GET /privacy   GET|POST /webhook   POST /mpesa/callback?key=..
             GET /t/<token> (ticket page, what the QR code opens)   GET /qr/<token>.png   GET /poster/<event>.png
   Staff:    /staff (sign in with DOOR_PASSWORD to check people in, ADMIN_PASSWORD to also see attendees and money)
   Every minute it sends the reminders that are due and checks unanswered payments. */

import { createBot, eventById } from "./bot.js";
import { createDb, prepareDb } from "./db.js";
import { createWhatsApp, validSignature, parseIncoming, safeEqual, hmac, graph } from "./whatsapp.js";
import { createMpesa, parseCallback } from "./mpesa.js";
import { qrPng } from "./qr.js";
import { loginPage, ticketPage, staffPage, attendeesPage, attendeesCsv, privacyPage } from "./pages.js";

const message = (e) => (e && e.message) || String(e);
const publicUrl = (env, url) => (env.PUBLIC_URL || (url && url.origin) || "").replace(/\/+$/, "");

function setup(env, ctx, origin) {
    return createBot({
        db: createDb(env.DB), wa: createWhatsApp(env),
        mpesa: createMpesa(env, `${origin}/mpesa/callback?key=${encodeURIComponent(env.CALLBACK_SECRET || "")}`),
        businessName: env.BUSINESS_NAME || "Our", publicUrl: origin,
        defer: (p) => ctx.waitUntil(p.catch(e => console.error("Later task failed: " + message(e))))
    });
}

const json = (data, status = 200) => Response.json(data, { status });
const localPath = (p) => (/^\/(staff|t\/[0-9a-f]{32})$/.test(p || "") ? p : "/staff");
const png = (bytes) => new Response(bytes, { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" } });
const go = (path, headers = {}) => new Response(null, { status: 303, headers: { Location: path, ...headers } });

/* ---------- staff sign-in: a signed cookie, valid 14 hours ---------- */

async function staffRole(request, env) {
    const m = /(?:^|;\s*)staff=(admin|door)\.(\d+)\.([0-9a-f]{64})/.exec(request.headers.get("cookie") || "");
    if (!m || !env.ADMIN_PASSWORD || Number(m[2]) < Date.now()) return null;
    return safeEqual(m[3], await sign(env, m[1], m[2])) ? m[1] : null;
}
// Changing either password signs everyone out.
const sign = (env, role, until) => hmac(`${env.ADMIN_PASSWORD}\n${env.DOOR_PASSWORD || ""}`, `staff.${role}.${until}`);
const cookie = (value, age) => ({ "Set-Cookie": `staff=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax` });

async function login(request, env, db) {
    const form = await request.formData();
    const next = localPath(String(form.get("next") || ""));
    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    if (await db.tooManyLogins(ip)) return loginPage(next, "Too many tries. Wait 15 minutes.");
    const given = String(form.get("password") || "");
    const role = env.ADMIN_PASSWORD && safeEqual(given, env.ADMIN_PASSWORD) ? "admin"
        : env.DOOR_PASSWORD && env.ADMIN_PASSWORD && safeEqual(given, env.DOOR_PASSWORD) ? "door" : null;
    if (!role) { await db.loginFailed(ip); return loginPage(next, "Wrong password."); }
    const until = Date.now() + 14 * 3600e3;
    return go(next, cookie(`${role}.${until}.${await sign(env, role, until)}`, 14 * 3600));
}

/* ---------- WhatsApp setup buttons ---------- */

const REMINDER_BODY = "Hello {{1}}, this is a reminder of your registration for {{2}}.\n\nDate: {{3}}\nTime: {{4}}\nVenue: {{5}}\nTicket code: {{6}}\n\nTap the button below to get your QR ticket for the entrance.";

async function metaCall(env, path, init) {
    const res = await graph(env, path, init);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((j.error && (j.error.error_user_msg || j.error.message)) || `Meta answered ${res.status}`);
    return j;
}

// Points this number's messages at this Worker, even if the same Meta app also runs WhatsApp Shop.
async function connectNumber(env, origin) {
    await metaCall(env, `${env.WHATSAPP_WABA_ID}/subscribed_apps`, { method: "POST" });
    await metaCall(env, env.WHATSAPP_PHONE_NUMBER_ID, { method: "POST", body: {
        webhook_configuration: { override_callback_uri: origin + "/webhook", verify_token: env.WHATSAPP_VERIFY_TOKEN } } });
    return "Connected. Send \"hi\" to the number to try it.";
}

// Gives the number back to the Meta app's main address, e.g. WhatsApp Shop.
async function disconnectNumber(env) {
    await metaCall(env, env.WHATSAPP_PHONE_NUMBER_ID, { method: "POST", body: { webhook_configuration: { override_callback_uri: "" } } });
    return "Disconnected. Messages to this number now go to the Meta app's main address again.";
}

async function numberStatus(env, origin) {
    if (!env.WHATSAPP_PHONE_NUMBER_ID) return { text: "WHATSAPP_PHONE_NUMBER_ID is not set yet" };
    try {
        const j = await metaCall(env, `${env.WHATSAPP_PHONE_NUMBER_ID}?fields=display_phone_number,webhook_configuration`);
        const connected = ((j.webhook_configuration || {}).phone_number || "") === origin + "/webhook";
        return { connected, text: `${j.display_phone_number}, ${connected ? "connected" : "not connected yet"}` };
    } catch (e) { return { text: "could not check: " + message(e) }; }
}

// Meta refuses a request whose proof was made with the wrong app secret, so this tests the secret itself.
async function secretStatus(env) {
    if (!env.WHATSAPP_APP_SECRET) return "not set yet";
    try {
        await metaCall(env, `${env.WHATSAPP_PHONE_NUMBER_ID}?fields=id&appsecret_proof=${await hmac(env.WHATSAPP_APP_SECRET, env.WHATSAPP_TOKEN || "")}`);
        return "correct";
    } catch (e) { return /appsecret_proof/i.test(message(e)) ? "WRONG. Copy it again from Meta" : "could not check: " + message(e); }
}

async function submitTemplate(env) {
    const j = await metaCall(env, `${env.WHATSAPP_WABA_ID}/message_templates`, { method: "POST", body: {
        name: env.REMINDER_TEMPLATE || "event_reminder", language: env.REMINDER_TEMPLATE_LANG || "en", category: "UTILITY",
        components: [
            { type: "BODY", text: REMINDER_BODY, example: { body_text: [["Jane Wanjiru", "Leadership Summit 2027",
                "Thursday 18 March 2027 (tomorrow)", "9:00 AM - 1:00 PM", "Sarit Centre, Nairobi", "7KQ2M9XA"]] } },
            { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Show my QR ticket" }] }
        ] } });
    return `Sent to Meta. Status: ${j.status || "PENDING"}.`;
}

async function templateStatus(env) {
    if (!env.WHATSAPP_WABA_ID) return "WHATSAPP_WABA_ID is not set yet";
    try {
        const name = env.REMINDER_TEMPLATE || "event_reminder";
        const j = await metaCall(env, `${env.WHATSAPP_WABA_ID}/message_templates?fields=name,status,category,rejected_reason&name=${encodeURIComponent(name)}`);
        const t = (j.data || []).find(x => x.name === name);
        if (!t) return "not sent to Meta yet";
        return `${t.status.toLowerCase()} (${t.category.toLowerCase()})${t.status === "REJECTED" ? ": " + t.rejected_reason : ""}`;
    } catch (e) { return "could not check: " + message(e); }
}

/* ---------- routes ---------- */

async function route(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const get = request.method === "GET", post = request.method === "POST";
    const origin = publicUrl(env, url);
    await prepareDb(env.DB);
    const db = createDb(env.DB);
    let m;

    if (path === "/" && get) return json({ service: "Event registration", status: "online" });
    if (path === "/privacy" && get) return privacyPage(env.BUSINESS_NAME || "Our");

    if (path === "/webhook" && get) {
        const ok = url.searchParams.get("hub.mode") === "subscribe" && env.WHATSAPP_VERIFY_TOKEN &&
            safeEqual(url.searchParams.get("hub.verify_token") || "", env.WHATSAPP_VERIFY_TOKEN);
        return ok ? new Response(url.searchParams.get("hub.challenge") || "") : new Response("Forbidden", { status: 403 });
    }
    if (path === "/webhook" && post) {
        const raw = await request.text();
        if (!(await validSignature(raw, request.headers.get("x-hub-signature-256"), env.WHATSAPP_APP_SECRET))) {
            console.warn("WhatsApp message refused: its signature does not match WHATSAPP_APP_SECRET");
            await db.noteProblem("A message was refused because WHATSAPP_APP_SECRET doesn't match");
            return new Response("Bad signature", { status: 401 });
        }
        ctx.waitUntil((async () => {
            const { messages, failures } = parseIncoming(JSON.parse(raw), env.WHATSAPP_PHONE_NUMBER_ID);
            const bot = setup(env, ctx, origin);
            for (const f of failures) {
                console.error(`WhatsApp could not deliver ${f.id}: ${f.error}`);
                await db.noteProblem(`WhatsApp could not deliver a message: ${f.error}`);
                await bot.handleDeliveryFailure(f).catch(e => console.error("Resending failed: " + message(e)));
            }
            for (const msg of messages) {
                try { if (!msg.id || await db.firstTime(msg.id)) await bot.handleMessage(msg); }
                catch (e) { console.error("Message error: " + message(e)); await db.noteProblem(message(e)); }
            }
        })().catch(e => console.error("Webhook error: " + message(e))));
        return new Response("OK");
    }

    if (path === "/mpesa/callback" && post) {
        const accepted = json({ ResultCode: 0, ResultDesc: "Accepted" });
        if (!env.CALLBACK_SECRET || !safeEqual(url.searchParams.get("key") || "", env.CALLBACK_SECRET)) { console.warn("Payment message with a wrong key ignored"); return accepted; }
        const result = parseCallback(await request.json().catch(() => null));
        if (result) ctx.waitUntil(setup(env, ctx, origin).handleCallback(result).catch(e => console.error("Payment message error: " + message(e))));
        return accepted;
    }

    if ((m = /^\/qr\/([0-9a-f]{32})\.png$/.exec(path)) && get) {
        const r = await db.byToken(m[1]);
        return r && r.status === "CONFIRMED" ? png(await qrPng(`${origin}/t/${r.token}`)) : json({ error: "Not found." }, 404);
    }
    if ((m = /^\/poster\/([\w-]+)\.png$/.exec(path)) && get) {
        const e = eventById(m[1]);
        return e ? png(await qrPng(waLink(env, e), 24)) : json({ error: "Not found." }, 404);
    }

    const role = await staffRole(request, env);

    if (m = /^\/t\/([0-9a-f]{32})$/.exec(path)) {
        if (get) return ticketPage(await db.byToken(m[1]), role, Date.now());
        if (post) {
            if (!role) return go(`/staff?next=${path}`);
            const n = Number((await request.formData()).get("n"));
            const ok = Number.isInteger(n) && n > 0 && await db.admit(m[1], n);
            return ticketPage(await db.byToken(m[1]), role, Date.now(), ok ? n : 0);
        }
    }

    if (path === "/staff/login" && post) return login(request, env, db);
    if (path === "/staff" || path.startsWith("/staff/")) {
        const next = localPath(url.searchParams.get("next"));
        if (!role) return loginPage(next);
        if (path === "/staff" && get && next !== "/staff") return go(next);
        if (path === "/staff/logout" && post) return go("/staff", cookie("", 0));
        if (path === "/staff/find" && get) {
            const code = (url.searchParams.get("code") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
            const r = await db.byCode(code);
            return r ? go(`/t/${r.token}`) : ticketPage(null, role);
        }
        const home = async (note) => {
            const [totals, ...checks] = await Promise.all([db.eventTotals(),
                ...(role === "admin" ? [templateStatus(env), numberStatus(env, origin), secretStatus(env), db.messageHealth()] : [])]);
            const [template, number, secret, health] = checks;
            return staffPage({ role, note, totals, template, number, secret, health, waLink: (e) => waLink(env, e) });
        };
        if (path === "/staff" && get) return home();
        if (role !== "admin") return go("/staff");
        const action = { "/staff/setup/connect": connectNumber, "/staff/setup/disconnect": disconnectNumber, "/staff/setup/template": submitTemplate }[path];
        if (post && action) {
            try { return await home(await action(env, origin)); }
            catch (e) { return home("That did not work: " + message(e)); }
        }
        if ((m = /^\/staff\/events\/([\w-]+?)(\.csv)?$/.exec(path)) && get && eventById(m[1])) {
            const e = eventById(m[1]);
            return (m[2] ? attendeesCsv : attendeesPage)(e, await db.attendees(e.id));
        }
    }
    return json({ error: "Not found." }, 404);
}

const waLink = (env, e) => `https://wa.me/${env.WHATSAPP_NUMBER}?text=${encodeURIComponent("Register " + e.id)}`;

export default {
    async fetch(request, env, ctx) {
        try { return await route(request, env, ctx); }
        catch (e) { console.error("Error: " + message(e)); return json({ error: "Something went wrong." }, 500); }
    },
    async scheduled(_event, env, ctx) {
        await prepareDb(env.DB);
        const bot = setup(env, ctx, publicUrl(env));
        await bot.checkPayments().catch(e => console.error("Payment checks failed: " + message(e)));
        await bot.sendReminders().catch(e => console.error("Reminders failed: " + message(e)));
        await createDb(env.DB).cleanup();
    }
};
