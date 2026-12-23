/* WhatsApp Cloud API: send messages, check webhook signatures, read incoming messages. */

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export function graph(env, path, init = {}) {
    return fetch(`https://graph.facebook.com/${env.GRAPH_API_VERSION || "v26.0"}/${path}`, {
        ...init,
        headers: { Authorization: "Bearer " + env.WHATSAPP_TOKEN, "Content-Type": "application/json" },
        ...(init.body ? { body: JSON.stringify(init.body) } : {})
    });
}

export function createWhatsApp(env) {
    // Returns the message id. People with a WhatsApp username can arrive without a phone number;
    // they are addressed by their WhatsApp user id (which contains letters) in "recipient" instead of "to".
    async function send(user, payload) {
        const res = await graph(env, `${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
            method: "POST",
            body: { messaging_product: "whatsapp", recipient_type: "individual",
                ...(/^\d+$/.test(user) ? { to: user } : { recipient: user }), ...payload }
        });
        if (!res.ok) throw new Error(`WhatsApp send failed (${res.status}): ${await res.text()}`);
        const j = await res.json().catch(() => ({}));
        return j.messages && j.messages[0] && j.messages[0].id;
    }

    return {
        text: (to, text) => send(to, { type: "text", text: { body: cut(text, 4096) } }),
        image: (to, url, caption) => send(to, { type: "image", image: { link: url, caption: cut(caption || "", 1024) } }),
        buttons: (to, text, buttons, imageUrl) => send(to, {
            type: "interactive",
            interactive: {
                type: "button",
                ...(imageUrl ? { header: { type: "image", image: { link: imageUrl } } } : {}),
                body: { text: cut(text, 1024) },
                action: { buttons: buttons.slice(0, 3).map(b => ({ type: "reply", reply: { id: b.id, title: cut(b.title, 20) } })) }
            }
        }),
        list: (to, text, button, rows) => send(to, {
            type: "interactive",
            interactive: {
                type: "list",
                body: { text: cut(text, 4096) },
                action: { button: cut(button, 20), sections: [{ title: "Options", rows: rows.slice(0, 10).map(r => ({
                    id: r.id, title: cut(r.title, 24), ...(r.description ? { description: cut(r.description, 72) } : {})
                })) }] }
            }
        }),
        // An approved template: the only kind of message WhatsApp allows after 24 hours of silence.
        template: (to, values, buttonPayload) => send(to, {
            type: "template",
            template: {
                name: env.REMINDER_TEMPLATE || "event_reminder",
                language: { code: env.REMINDER_TEMPLATE_LANG || "en" },
                components: [
                    { type: "body", parameters: values.map(v => ({ type: "text", text: String(v).replace(/\s+/g, " ").trim() || "-" })) },
                    { type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: buttonPayload }] }
                ]
            }
        })
    };
}

export async function hmac(key, text) {
    const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text)));
    return [...sig].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a, b) {
    a = String(a); b = String(b);
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

export async function validSignature(raw, header, appSecret) {
    if (!appSecret || !header || !header.startsWith("sha256=")) return false;
    return safeEqual(header.slice(7), await hmac(appSecret, raw));
}

// One webhook body -> { messages: [{ id, from, name, text, replyId }], failures: [{ id, error }] }.
// Anything meant for another number (e.g. WhatsApp Shop's) is ignored.
export function parseIncoming(body, phoneNumberId) {
    const messages = [], failures = [];
    for (const entry of (body && body.entry) || []) for (const change of entry.changes || []) {
        const v = change.value || {};
        if (change.field !== "messages" || (phoneNumberId && v.metadata && String(v.metadata.phone_number_id) !== String(phoneNumberId))) continue;
        for (const s of v.statuses || []) if (s.status === "failed") {
            failures.push({ id: s.id, error: (s.errors || []).map(e => `${e.code} ${e.title || e.message || ""}`).join("; ") || "failed" });
        }
        const names = {};
        for (const c of v.contacts || []) for (const id of [c.wa_id, c.user_id]) if (id) names[id] = c.profile && c.profile.name;
        for (const m of v.messages || []) {
            const from = m.from || m.from_user_id;
            if (!from) continue;
            const msg = { id: m.id, from, name: names[from], text: "", replyId: "" };
            if (m.type === "text") msg.text = (m.text && m.text.body) || "";
            else if (m.type === "interactive") {
                const r = (m.interactive && (m.interactive.button_reply || m.interactive.list_reply)) || {};
                msg.replyId = r.id || "";
            } else if (m.type === "button") msg.replyId = (m.button && m.button.payload) || "";
            else if (m.type === "reaction" || m.type === "system") continue;
            messages.push(msg);
        }
    }
    return { messages, failures };
}
