/* WhatsApp Shop (Cloudflare Worker)
   Customers chat with your WhatsApp number to buy items or register for events,
   and pay with an M-Pesa STK Push. Setup: README.md

   Routes
     GET  /                       health check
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
        defer: (p) => ctx.waitUntil(p.catch(e => console.error("Deferred error:", e)))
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
                    for (const msg of parseIncoming(JSON.parse(raw))) {
                        try {
                            if (msg.id && !(await db.firstTime(msg.id))) continue;
                            await bot.handleMessage(msg);
                        } catch (e) {
                            console.error("Message error:", e);
                        }
                    }
                })());
                return new Response("OK");
            }

            if (path === "/mpesa/callback" && request.method === "POST") {
                const accepted = json({ ResultCode: 0, ResultDesc: "Accepted" });
                if (env.CALLBACK_SECRET && !safeEqual(url.searchParams.get("key") || "", env.CALLBACK_SECRET)) {
                    console.warn("Callback with wrong key rejected");
                    return accepted;
                }
                const result = parseCallback(await request.json().catch(() => null));
                if (result) {
                    const bot = setup(env, ctx, origin);
                    ctx.waitUntil(bot.handleCallback(result).catch(e => console.error("Callback error:", e)));
                }
                return accepted;
            }

            if (path === "/admin/orders" && request.method === "GET") {
                const given = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
                if (!env.ADMIN_TOKEN || !safeEqual(given, env.ADMIN_TOKEN)) return json({ error: "Not allowed." }, 401);
                const status = url.searchParams.get("status") || undefined;
                const orders = await createDb(env.DB).listOrders(status);
                if (url.searchParams.get("format") === "csv") return csv(orders);
                return json({ count: orders.length, orders });
            }

            return json({ error: "Not found." }, 404);
        } catch (e) {
            console.error("Unhandled error:", e);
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
