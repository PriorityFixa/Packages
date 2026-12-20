/* Builds flow/order-flow.json (the "Order now" WhatsApp Flow) from src/catalog.js.
   Run after changing items or events:  npm run flow
   Then paste the file into WhatsApp Manager > Account tools > Flows > your flow > Edit, and publish. */
import { writeFileSync, mkdirSync } from "node:fs";
import catalog from "../src/catalog.js";

const active = (x) => x.active !== false;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const money = (n) => (n ? `${catalog.currency} ${Number(n).toLocaleString("en-KE")}` : "Free");

const options = [];
for (const p of catalog.products.filter(active)) {
    options.push({ id: `P:${p.id}`, title: cut(p.name, 30), description: cut(`🛍️ ${money(p.price)} · ${p.description || ""}`, 300) });
}
for (const e of catalog.events.filter(active)) {
    for (const t of e.tickets.filter(active)) {
        options.push({ id: `T:${e.id}|${t.id}`, title: cut(`${e.title}`, 30), description: cut(`🎟️ ${t.name} · ${money(t.price)} · ${e.date}`, 300) });
    }
}

const flow = {
    version: "6.3",
    screens: [{
        id: "ORDER",
        title: "Order now",
        terminal: true,
        success: true,
        data: {},
        layout: {
            type: "SingleColumnLayout",
            children: [
                { type: "TextHeading", text: "What would you like?" },
                { type: "TextBody", text: "Pick an item or event ticket, choose how many, and pay with M-Pesa." },
                { type: "Dropdown", name: "item", label: "Item or ticket", required: true, "data-source": options },
                { type: "TextInput", name: "qty", label: "How many?", "input-type": "number", required: true, "helper-text": "1 to 20" },
                { type: "TextInput", name: "phone", label: "M-Pesa number", "input-type": "phone", required: false,
                  "helper-text": "Leave empty to pay with this WhatsApp number" },
                { type: "TextInput", name: "attendee", label: "Name on ticket (events only)", required: false },
                { type: "TextCaption", text: "You'll get an M-Pesa prompt on your phone. Enter your PIN to pay." },
                { type: "Footer", label: "Pay with M-Pesa", "on-click-action": {
                    name: "complete",
                    payload: { item: "${form.item}", qty: "${form.qty}", phone: "${form.phone}", attendee: "${form.attendee}" }
                } }
            ]
        }
    }]
};

mkdirSync(new URL("../flow/", import.meta.url), { recursive: true });
writeFileSync(new URL("../flow/order-flow.json", import.meta.url), JSON.stringify(flow, null, 2) + "\n");
console.log(`flow/order-flow.json written with ${options.length} choices`);
