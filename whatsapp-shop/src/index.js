/* WhatsApp Shop (Cloudflare Worker)
   Customers chat with your WhatsApp number to buy items or register for events,
   and pay with an M-Pesa STK Push. Setup: README.md

   Routes
     GET  /                       health check
     GET  /privacy                privacy policy (Meta asks for one before the app is published)
     GET  /webhook                Meta checks the webhook (verify token)
     POST /webhook                incoming WhatsApp messages (signature checked)
     POST /mpesa/callback?key=..  Safaricom's payment result (CALLBACK_SECRET checked)
     GET  /admin/orders           orders list, needs  Authorization: Bearer <ADMIN_TOKEN>
                                  ?status=PAID|PENDING|FAILED   &format=csv
   Every minute (cron) it asks Safaricom about payments whose callback never arrived. */

import { createBot } from "./bot.js";
import { createDb } from "./db.js";
import { createWhatsApp, validSignature, parseIncoming, safeEqual } from "./whatsapp.js";
import { createMpesa, parseCallback } from "./mpesa.js";

function setup(env, ctx, origin) {
    const callbackUrl = (env.MPESA_CALLBACK_URL || (origin + "/mpesa/callback")) +
        (env.CALLBACK_SECRET ? "?key=" + encodeURIComponent(env.CALLBACK_SECRET) : "");
    return createBot({
        db: createDb(env.DB),
        wa: createWhatsApp(env),
        mpesa: createMpesa(env, callbackUrl),
        businessName: env.BUSINESS_NAME || "WhatsApp Shop",
        publicUrl: origin,
        catalogId: env.WHATSAPP_CATALOG_ID || "",
        flowId: env.WHATSAPP_FLOW_ID || "",
        flowDraft: env.WHATSAPP_FLOW_DRAFT === "true",
        defer: (p) => ctx.waitUntil(p.catch(e => console.error("Deferred error: " + (e && e.message ? e.message : String(e)))))
    });
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { "Content-Type": "application/json" }
});

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const path = url.pathname.replace(/\/+$/, "") || "/";
        // Callbacks must reach this Worker by its public address; remember it from the first request.
        const origin = env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/+$/, "") : url.origin;

        try {
            if (path === "/" && request.method === "GET") {
                return json({ service: "WhatsApp Shop", status: "online" });
            }

            if (path === "/privacy" && request.method === "GET") {
                return privacyPage(env.BUSINESS_NAME || "WhatsApp Shop");
            }

            if (path === "/webhook" && request.method === "GET") {
                const ok = url.searchParams.get("hub.mode") === "subscribe" && env.WHATSAPP_VERIFY_TOKEN &&
                    safeEqual(url.searchParams.get("hub.verify_token") || "", env.WHATSAPP_VERIFY_TOKEN);
                return ok ? new Response(url.searchParams.get("hub.challenge") || "") : new Response("Forbidden", { status: 403 });
            }

            if (path === "/webhook" && request.method === "POST") {
                const raw = await request.text();
                if (!(await validSignature(raw, request.headers.get("x-hub-signature-256"), env.WHATSAPP_APP_SECRET))) {
                    return new Response("Bad signature", { status: 401 });
                }
                const bot = setup(env, ctx, origin);
                const db = createDb(env.DB);
                // Answer Meta at once; handle the messages in the background.
                ctx.waitUntil((async () => {
                    const body = JSON.parse(raw);
                    // Meta reports messages it could not deliver; show why in the logs.
                    for (const entry of body.entry || []) for (const change of entry.changes || []) {
                        for (const st of (change.value && change.value.statuses) || []) {
                            if (st.status === "failed") console.error("WhatsApp delivery failed: " + JSON.stringify(st.errors || []));
                        }
                    }
                    for (const msg of parseIncoming(body)) {
                        try {
                            if (msg.id && !(await db.firstTime(msg.id))) continue;
                            await bot.handleMessage(msg);
                        } catch (e) {
                            console.error("Message error: " + (e && e.message ? e.message : String(e)));
                        }
                    }
                })());
                return new Response("OK");
            }

            if (path === "/mpesa/callback" && request.method === "POST") {
                const accepted = json({ ResultCode: 0, ResultDesc: "Accepted" });
                if (!env.CALLBACK_SECRET || !safeEqual(url.searchParams.get("key") || "", env.CALLBACK_SECRET)) {
                    console.warn("Callback rejected: wrong key, or CALLBACK_SECRET is not set");
                    return accepted;
                }
                const result = parseCallback(await request.json().catch(() => null));
                if (result) {
                    const bot = setup(env, ctx, origin);
                    ctx.waitUntil(bot.handleCallback(result).catch(e => console.error("Callback error: " + (e && e.message ? e.message : String(e)))));
                }
                return accepted;
            }

            if (path === "/admin/orders" && request.method === "GET") {
                const db = createDb(env.DB);
                const ip = request.headers.get("cf-connecting-ip") || "unknown";
                if (await db.tooManyLogins(ip)) return json({ error: "Too many tries. Wait 15 minutes." }, 429);
                const given = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
                if (!env.ADMIN_TOKEN || !safeEqual(given, env.ADMIN_TOKEN)) {
                    await db.loginFailed(ip);
                    return json({ error: "Not allowed." }, 401);
                }
                const status = url.searchParams.get("status") || undefined;
                const orders = await db.listOrders(status);
                if (url.searchParams.get("format") === "csv") return csv(orders);
                return json({ count: orders.length, orders });
            }

            return json({ error: "Not found." }, 404);
        } catch (e) {
            console.error("Unhandled error: " + (e && e.message ? e.message : String(e)));
            return json({ error: "Something went wrong." }, 500);
        }
    },

    async scheduled(_event, env, ctx) {
        const bot = setup(env, ctx, env.PUBLIC_URL || "");
        await bot.checkPending();
    }
};

function csv(orders) {
    const cols = ["ref", "createdAt", "status", "kind", "summary", "total", "phone", "user", "attendee", "receipt", "paidAt"];
    const cell = (v) => {
        let s = v == null ? "" : String(v);
        if (/^[=+\-@]/.test(s)) s = "'" + s;   // stop spreadsheets running it as a formula
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [cols.join(","), ...orders.map(o => cols.map(c => cell(o[c])).join(","))];
    return new Response(lines.join("\n"), {
        headers: { "Content-Type": "text/csv", "Content-Disposition": "attachment; filename=whatsapp-shop-orders.csv" }
    });
}

function privacyPage(name) {
    const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const n = esc(name);
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${n} WhatsApp Shop - Privacy policy</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;line-height:1.6;color:#222}h1{font-size:1.6em}</style></head><body>
<h1>${n} WhatsApp Shop: privacy policy</h1>
<p>${n} uses WhatsApp Shop to let you buy items and register for events by chatting with us on WhatsApp and paying with M-Pesa.</p>
<h2>What we collect</h2>
<p>Your WhatsApp number and profile name, the messages you send to our WhatsApp Shop, what you order, the attendee names you give for events, the M-Pesa number you pay with, and the M-Pesa receipt number for your payment.</p>
<h2>Why we use it</h2>
<p>Only to run your order: to show you menus, take payment through M-Pesa, send your receipt or ticket, and keep a record of sales. We do not sell your information or use it for advertising.</p>
<h2>Who we share it with</h2>
<p>Meta (WhatsApp), which carries the messages; Safaricom (M-Pesa), which processes payments; and Cloudflare, which hosts the service and stores the order records.</p>
<h2>How long we keep it</h2>
<p>Order records are kept as business and tax records. Chat progress is replaced as you use the shop.</p>
<h2>Your choices</h2>
<p>To see or delete your information, send a WhatsApp message to our number saying so, and we will act on it.</p>
</body></html>`;
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
