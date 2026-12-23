/* Web pages: the ticket behind each QR code, the staff pages and the privacy policy. */
import catalog from "./events.js";
import { money, eventById, ticketName } from "./bot.js";
import { kenyaTime, longDate, timeRange, stamp, sameDay, reminderTimes } from "./schedule.js";

export const esc = (t) => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const CSS = `:root{color-scheme:light;--ink:#1d2733;--soft:#5b6875;--line:#d9dfe5;--accent:#0b6e4f}
*{box-sizing:border-box}body{margin:0;font:17px/1.5 system-ui,sans-serif;color:var(--ink);background:#f4f6f8}
main{max-width:640px;margin:0 auto;padding:20px 16px 48px}main.wide{max-width:1000px}
h1{font-size:1.5rem;line-height:1.25;margin:.2em 0 .5em}h2{font-size:1.15rem;margin:0 0 .4em}p{margin:.4em 0}
.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px;margin:14px 0}
.soft{color:var(--soft)}.qr{display:block;width:min(100%,320px);margin:8px auto;image-rendering:pixelated}
.state{border-radius:12px;padding:16px 18px;color:#fff;font-size:1.3rem;font-weight:700;margin:14px 0}
.ok{background:#0b6e4f}.bad{background:#b3261e}.warn{background:#8a5300}
button,.btn{display:inline-block;min-height:48px;padding:11px 18px;border:0;border-radius:10px;background:var(--accent);color:#fff;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
button.big{width:100%;font-size:1.2rem;padding:16px;margin-top:10px}button.quiet,.btn.quiet{background:#fff;color:var(--accent);border:1px solid var(--accent)}
:focus-visible{outline:3px solid #f0a500;outline-offset:2px}
input{width:100%;min-height:48px;padding:10px 12px;border:1px solid #8895a1;border-radius:10px;font:inherit}label{display:block;font-weight:600;margin-bottom:6px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:12px}.nums{display:flex;gap:24px;flex-wrap:wrap}.nums b{display:block;font-size:1.5rem}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:.95rem}th,td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
.err{color:#b3261e;font-weight:600;overflow-wrap:anywhere}form{margin:0}`;

export function page(title, body, { status = 200, wide = false, headers = {} } = {}) {
    return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${CSS}</style></head><body><main${wide ? ' class="wide"' : ""}>${body}</main></body></html>`, {
        status,
        headers: {
            "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "same-origin", "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
            ...headers
        }
    });
}

export function loginPage(next, error) {
    return page("Staff sign in", `<h1>Staff sign in</h1><form class="card" method="post" action="/staff/login">
<input type="hidden" name="next" value="${esc(next)}"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required autofocus>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}<div class="row"><button>Sign in</button></div></form>`, { status: error ? 401 : 200 });
}

export function ticketPage(r, staff, now, done) {
    const e = r && eventById(r.eventId);
    if (!e) return page("Ticket not found", `<div class="state bad">Not a valid ticket</div><p>This code doesn't match any registration.</p>${staff ? `<a class="btn quiet" href="/staff">Staff page</a>` : ""}`, { status: 404 });
    const left = r.people - r.admitted;
    const start = kenyaTime(e.starts);
    let top = "";
    if (r.status !== "CONFIRMED") top = `<div class="state bad">Not paid</div>`;
    else if (staff) {
        if (done) top = `<div class="state ok">Checked in ${done}. ${left ? `${left} still to come` : "All in"}</div>`;
        else if (!left) top = `<div class="state bad">Already used, ${esc(stamp(r.admittedAt))}</div>`;
        else if (!sameDay(start, now)) top = `<div class="state warn">Valid ticket, but this event is on ${esc(longDate(start))}</div>`;
        else top = `<div class="state ok">Valid: ${left} to let in</div>`;
    } else if (!left) top = `<div class="state warn">This ticket has been used</div>`;
    const admit = staff && r.status === "CONFIRMED" && left && !done ? `<form method="post" action="/t/${r.token}">
<button class="big" name="n" value="${left}">Check in ${left === 1 ? "1 person" : `all ${left}`}</button>${left > 1 ? `<button class="big quiet" name="n" value="1">Check in 1 only</button>` : ""}</form>` : "";
    return page(e.title, `${top}<h1>${esc(e.title)}</h1><div class="card"><p>${esc(longDate(start))}<br>${esc(timeRange(e))}<br>${esc(e.venue)}</p>
<p><b>${esc(r.name)}</b><br>${r.qty} × ${esc(ticketName(e, r.ticketId))}<br>Ticket code: <b>${esc(r.code)}</b></p>
${!staff && r.status === "CONFIRMED" ? `<img class="qr" src="/qr/${r.token}.png" alt="QR code for ticket ${esc(r.code)}">` : ""}${admit}</div>
${staff ? `<a class="btn quiet" href="/staff">Staff page</a>` : `<p class="soft"><a href="/staff?next=/t/${r.token}">Event staff: sign in to check this ticket in</a></p>`}`);
}

export function staffPage({ role, totals, waLink, template, number, secret, health, note }) {
    const cards = catalog.events.filter(e => e.active !== false).map(e => {
        const t = totals[e.id] || { people: 0, arrived: 0, money: 0, reminded: 0, failed: 0 };
        const times = reminderTimes(e, catalog.reminders).map(r => stamp(r.due)).join("<br>");
        return `<section class="card"><h2>${esc(e.title)}</h2><p class="soft">${esc(longDate(kenyaTime(e.starts)))}, ${esc(timeRange(e))}</p>
<div class="nums"><div><b>${t.people}</b>registered</div><div><b>${t.arrived}</b>arrived</div>${role === "admin" ? `<div><b>${esc(money(t.money))}</b>paid</div><div><b>${t.reminded}</b>reminders sent</div>` : ""}</div>
${role === "admin" ? `${t.failed ? `<p class="err">${t.failed} reminder(s) failed. ${esc(t.error)}</p>` : ""}<details><summary>Reminder times</summary><p>${times || "None"}</p></details>
<p>Poster link: <a href="${esc(waLink(e))}">${esc(waLink(e))}</a></p>
<div class="row"><a class="btn" href="/staff/events/${esc(e.id)}">Attendees</a><a class="btn quiet" href="/staff/events/${esc(e.id)}.csv">Download for Excel</a><a class="btn quiet" href="/poster/${esc(e.id)}.png">Poster QR code</a></div>` : ""}</section>`;
    }).join("");
    return page("Event staff", `<h1>Events</h1>${note ? `<div class="card" role="status"><p>${esc(note)}</p></div>` : ""}
<section class="card"><h2>Check someone in</h2><p>Scan their QR code with your phone's camera and open the link. If it won't scan, type the ticket code:</p>
<form method="get" action="/staff/find" class="row"><div style="flex:1 1 200px"><label for="c">Ticket code</label><input id="c" name="code" autocapitalize="characters" autocomplete="off" required></div><button style="align-self:end">Find</button></form></section>
${cards}${role === "admin" ? `<section class="card"><h2>WhatsApp setup</h2><p>WhatsApp number: <b>${esc(number.text)}</b></p><p>App secret: <b>${esc(secret)}</b></p><p>Reminder message: <b>${esc(template)}</b></p>
<p>Last message received: <b>${esc(stamp(health.lastIn) || "none yet")}</b></p>${health.problem ? `<p class="err">Last problem, ${esc(stamp(health.problemAt))}: ${esc(health.problem)}</p>` : ""}
<div class="row">${number.connected
    ? `<form method="post" action="/staff/setup/disconnect"><button class="quiet">Disconnect the WhatsApp number</button></form>`
    : `<form method="post" action="/staff/setup/connect"><button class="quiet">Connect the WhatsApp number</button></form>`}
<form method="post" action="/staff/setup/template"><button class="quiet">Send reminder message to Meta for approval</button></form></div></section>` : ""}
<form method="post" action="/staff/logout"><button class="quiet">Sign out</button></form>`, { wide: true });
}

const COLUMNS = [
    ["Name", r => r.name], ["Ticket", (r, e) => ticketName(e, r.ticketId)], ["Tickets", r => r.qty], ["People", r => r.people], ["Arrived", r => r.admitted],
    ["WhatsApp", r => r.user], ["M-Pesa number", r => r.phone], ["Paid", r => r.total], ["Receipt", r => r.receipt],
    ["Code", r => r.code], ["Registered", r => stamp(r.confirmedAt)]
];

export function attendeesPage(e, list) {
    return page(e.title, `<p><a href="/staff">All events</a></p><h1>${esc(e.title)}</h1><div class="card scroll">${list.length ? `<table><thead><tr>${COLUMNS.map(c => `<th scope="col">${c[0]}</th>`).join("")}</tr></thead>
<tbody>${list.map(r => `<tr>${COLUMNS.map(c => `<td>${esc(c[1](r, e))}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "<p>Nobody has registered yet.</p>"}</div>
<a class="btn" href="/staff/events/${esc(e.id)}.csv">Download for Excel</a>`, { wide: true });
}

export function attendeesCsv(e, list) {
    const cell = (v) => {
        let s = String(v ?? "");
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // stop spreadsheets running it as a formula
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [COLUMNS.map(c => c[0]), ...list.map(r => COLUMNS.map(c => c[1](r, e)))].map(row => row.map(cell).join(","));
    return new Response("\ufeff" + lines.join("\r\n"), { headers: {
        "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", "Content-Disposition": `attachment; filename="${e.id}-attendees.csv"`
    } });
}

export function privacyPage(name) {
    const n = esc(name);
    return page(`${name} events: privacy policy`, `<h1>${n} events: privacy policy</h1>
<p>${n} lets you register for events by chatting with us on WhatsApp and, for paid events, paying with M-Pesa.</p>
<h2>What we collect</h2><p>Your WhatsApp number or user id and profile name, the name you give for the ticket, the events you register for, the M-Pesa number you pay with, the M-Pesa receipt number, and when your ticket is used at the entrance.</p>
<h2>Why we use it</h2><p>To register you, take payment, send your ticket, remind you before the event, and check you in. We do not sell your information or use it for advertising.</p>
<h2>Who handles it</h2><p>Meta (WhatsApp) carries the messages, Safaricom (M-Pesa) processes payments, and Cloudflare hosts the service and stores the records.</p>
<h2>How long we keep it</h2><p>Registrations are kept as business and tax records.</p>
<h2>Your choices</h2><p>To see or delete your information, send a WhatsApp message to our number saying so.</p>`);
}
