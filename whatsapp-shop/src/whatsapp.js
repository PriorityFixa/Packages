/* WhatsApp Cloud API: send texts, reply buttons (max 3) and lists (max 10 rows);
   check webhook signatures; read incoming messages. */

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export function createWhatsApp(env, log = console.log) {
    const version = env.GRAPH_API_VERSION || "v26.0";

    async function send(to, payload) {
        const body = { messaging_product: "whatsapp", recipient_type: "individual", to, ...payload };
        if (env.WHATSAPP_MODE === "console") { log(JSON.stringify(body)); return; }
        const res = await fetch(`https://graph.facebook.com/${version}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
            method: "POST",
            headers: { Authorization: "Bearer " + env.WHATSAPP_TOKEN, "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
        if (!res.ok) throw new Error(`WhatsApp send failed (${res.status}): ${await res.text()}`);
    }

    return {
        text: (to, text) => send(to, { type: "text", text: { body: cut(text, 4096), preview_url: true } }),

        image: (to, imageUrl, caption) => send(to, { type: "image", image: { link: imageUrl, caption: cut(caption || "", 1024) } }),

        // imageUrl (optional) shows a picture above the text.
        buttons: (to, text, buttons, imageUrl) => send(to, {
            type: "interactive",
            interactive: {
                type: "button",
                ...(imageUrl ? { header: { type: "image", image: { link: imageUrl } } } : {}),
                body: { text: cut(text, 1024) },
                action: { buttons: buttons.slice(0, 3).map(b => ({ type: "reply", reply: { id: b.id, title: cut(b.title, 20) } })) }
            }
        }),

        // Opens a WhatsApp Flow (a form screen) on the customer's phone.
        flow: (to, text, flowId, cta, screen, imageUrl, draft) => send(to, {
            type: "interactive",
            interactive: {
                type: "flow",
                ...(imageUrl ? { header: { type: "image", image: { link: imageUrl } } } : {}),
                body: { text: cut(text, 1024) },
                action: {
                    name: "flow",
                    parameters: {
                        flow_message_version: "3",
                        flow_id: flowId,
                        flow_token: "order",
                        flow_cta: cut(cta, 30),
                        flow_action: "navigate",
                        flow_action_payload: { screen },
                        ...(draft ? { mode: "draft" } : {})
                    }
                }
            }
        }),

        // Product cards from the WhatsApp catalogue (catalogId), up to 30 items.
        productList: (to, headerText, text, catalogId, sectionTitle, retailerIds) => send(to, {
            type: "interactive",
            interactive: {
                type: "product_list",
                header: { type: "text", text: cut(headerText, 60) },
                body: { text: cut(text, 1024) },
                action: {
                    catalog_id: catalogId,
                    sections: [{ title: cut(sectionTitle, 24), product_items: retailerIds.slice(0, 30).map(id => ({ product_retailer_id: id })) }]
                }
            }
        }),

        list: (to, text, buttonLabel, sectionTitle, rows) => send(to, {
            type: "interactive",
            interactive: {
                type: "list",
                body: { text: cut(text, 4096) },
                action: {
                    button: cut(buttonLabel, 20),
                    sections: [{
                        title: cut(sectionTitle, 24),
                        rows: rows.slice(0, 10).map(r => ({
                            id: r.id, title: cut(r.title, 24),
                            ...(r.description ? { description: cut(r.description, 72) } : {})
                        }))
                    }]
                }
            }
        })
    };
}

// Checks Meta's X-Hub-Signature-256 header against the raw body.
export async function validSignature(rawBody, header, appSecret) {
    if (!appSecret) return false;
    if (!header || !header.startsWith("sha256=")) return false;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret),
        { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
    const expected = [...sig].map(b => b.toString(16).padStart(2, "0")).join("");
    return safeEqual(header.slice(7), expected);
}

export function safeEqual(a, b) {
    a = String(a); b = String(b);
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

// One webhook body -> [{ id, from, name, text, replyId }]
export function parseIncoming(body) {
    const out = [];
    for (const entry of (body && body.entry) || []) {
        for (const change of entry.changes || []) {
            const value = change.value || {};
            const names = {};
            for (const c of value.contacts || []) names[c.wa_id] = c.profile && c.profile.name;
            for (const m of value.messages || []) {
                const msg = { id: m.id, from: m.from, name: names[m.from], text: "", replyId: "" };
                if (m.type === "text") msg.text = (m.text && m.text.body) || "";
                else if (m.type === "interactive") {
                    if (m.interactive && m.interactive.nfm_reply) {
                        // Answers from the "Order now" WhatsApp Flow.
                        try { msg.flow = JSON.parse(m.interactive.nfm_reply.response_json || "{}"); } catch { msg.flow = {}; }
                        out.push(msg);
                        continue;
                    }
                    const r = (m.interactive && (m.interactive.button_reply || m.interactive.list_reply)) || {};
                    msg.replyId = r.id || "";
                    msg.text = r.title || "";
                } else if (m.type === "button") msg.text = (m.button && m.button.text) || "";
                else if (m.type === "order") {
                    // Sent when the customer taps "Place order" on a cart built from the WhatsApp catalogue.
                    msg.order = ((m.order && m.order.product_items) || []).map(i => ({
                        id: String(i.product_retailer_id || ""), qty: Number(i.quantity) || 0
                    }));
                }
                out.push(msg);
            }
        }
    }
    return out;
}
