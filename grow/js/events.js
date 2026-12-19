/* =========================================================
   EVENTS
   Sample data. Replace with a fetch to the real API once it exists.

   Each event has ticket types. "capacity" and "sold" are sample
   numbers only: a live site needs the API to count sales and stop
   selling a ticket type when it is full.
========================================================= */

const ATTENDEE_STORAGE_KEY = "priorityfixa_attendee";

/* Ticket prices and seats here are only a fallback. The real ones are in the
   Worker's CATALOGUE and are loaded by js/catalogue.js when the page opens. */
const EVENTS = [

    /* ---------- Upcoming ---------- */

    {
        id: "evt-leadership-summit-2027",
        title: "Leadership Summit 2027",
        description: "A half-day summit on leading through change, with panel discussions and a live Q&A.",
        date: "2027-03-18",
        time: "9:00 AM – 1:00 PM",
        venueName: "Sarit Centre, Nairobi",
        lat: -1.2606,
        lng: 36.8066,
        isOnline: false,
        image: "https://images.pexels.com/photos/29708266/pexels-photo-29708266.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop",
        tickets: [
            { id: "early", name: "Early bird", price: 10, capacity: 50, sold: 50, note: "First 50 tickets" },
            { id: "standard", name: "Standard", price: 10, capacity: 200, sold: 143, note: "Full access" },
            { id: "vip", name: "VIP", price: 10, capacity: 30, sold: 22, note: "Front row seating" }
        ]
    },

    {
        id: "evt-voice-workshop-2027",
        title: "Finding Your Voice — Speaking Workshop",
        description: "A practical evening workshop on public speaking fundamentals for first-time speakers.",
        date: "2027-01-12",
        time: "6:00 PM – 8:30 PM",
        venueName: "Online (Zoom)",
        lat: null,
        lng: null,
        isOnline: true,
        image: "https://images.pexels.com/photos/8872475/pexels-photo-8872475.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop",
        tickets: [
            { id: "rsvp", name: "Free RSVP", price: 0, capacity: 100, sold: 61, note: "Join online" }
        ]
    },

    {
        id: "evt-team-retreat-2027",
        title: "Team Offsite: Building Trust",
        description: "A guided full-day retreat for leadership teams looking to reset and realign.",
        date: "2027-02-20",
        time: "8:30 AM – 4:00 PM",
        venueName: "Lake Naivasha Resort",
        lat: -0.7167,
        lng: 36.4333,
        isOnline: false,
        image: "https://images.pexels.com/photos/7551458/pexels-photo-7551458.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop",
        tickets: [
            { id: "single", name: "Single seat", price: 10, capacity: 40, sold: 31, note: "One person" },
            { id: "team", name: "Team of five", price: 10, capacity: 8, sold: 3, note: "Five people, one booking" }
        ]
    },

    /* ---------- Past ---------- */

    {
        id: "evt-leadership-summit",
        title: "Leadership Summit 2026",
        description: "A half-day summit on leading through change, with panel discussions and a live Q&A.",
        date: "2026-10-14",
        time: "9:00 AM – 1:00 PM",
        venueName: "Sarit Centre, Nairobi",
        lat: -1.2606,
        lng: 36.8066,
        isOnline: false,
        price: 10,
        image: "https://images.pexels.com/photos/29708258/pexels-photo-29708258.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop"
    },

    {
        id: "evt-voice-workshop",
        title: "Finding Your Voice — Speaking Workshop",
        description: "A practical evening workshop on public speaking fundamentals for first-time speakers.",
        date: "2026-11-02",
        time: "6:00 PM – 8:30 PM",
        venueName: "Online (Zoom)",
        lat: null,
        lng: null,
        isOnline: true,
        price: 0,
        image: "https://images.pexels.com/photos/8872482/pexels-photo-8872482.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop"
    },

    {
        id: "evt-team-retreat",
        title: "Team Offsite: Building Trust",
        description: "A guided full-day retreat for leadership teams looking to reset and realign.",
        date: "2026-12-05",
        time: "8:30 AM – 4:00 PM",
        venueName: "Lake Naivasha Resort",
        lat: -0.7167,
        lng: 36.4333,
        isOnline: false,
        price: 10,
        image: "https://images.pexels.com/photos/7551392/pexels-photo-7551392.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop"
    }

];


/* =========================
   HELPERS
========================= */

function escapeHtml(value) {

    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[char]));
}

function formatEventDate(dateStr) {

    const date = new Date(dateStr + "T00:00:00");

    return date.toLocaleDateString("en-KE", {
        day: "numeric",
        month: "short",
        year: "numeric"
    });
}

function todayISO() {

    const now = new Date();

    return [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0")
    ].join("-");
}

function isPastEvent(event) {
    return event.date < todayISO();
}

function getTickets(event) {

    if (Array.isArray(event.tickets) && event.tickets.length > 0) {
        return event.tickets;
    }

    return [{
        id: "general",
        name: "General",
        price: event.price || 0,
        capacity: null,
        sold: 0,
        note: ""
    }];
}

function ticketSeatsLeft(ticket) {

    if (ticket.capacity === null || ticket.capacity === undefined) {
        return Infinity;
    }

    return Math.max(0, ticket.capacity - (ticket.sold || 0));
}

function lowestPrice(event) {

    const tickets = getTickets(event);

    const available = tickets.filter(t => ticketSeatsLeft(t) > 0);

    const pool = available.length > 0 ? available : tickets;

    return Math.min(...pool.map(t => Number(t.price)));
}

function seatsInfo(event) {

    const tickets = getTickets(event);

    if (tickets.some(t => ticketSeatsLeft(t) === Infinity)) {
        return { left: null, soldOut: false, low: false, text: "" };
    }

    const left = tickets.reduce((sum, t) => sum + ticketSeatsLeft(t), 0);

    if (left === 0) {
        return { left, soldOut: true, low: false, text: "Sold out" };
    }

    const low = left <= 20;

    return {
        left,
        soldOut: false,
        low,
        text: low ? `Only ${left} left` : `${left} seats left`
    };
}

function getEventFromQuery() {

    const params = new URLSearchParams(window.location.search);

    const id = params.get("id");

    const found = EVENTS.find(event => event.id === id);

    if (found) {
        return found;
    }

    /* Events added in the owner dashboard arrive a moment later from the Worker
       (js/catalogue.js). Wait for them before falling back to another event. */
    if (id && !window.CATALOGUE_LOADED) {
        return null;
    }

    return EVENTS.find(event => !isPastEvent(event)) || EVENTS[0];
}


/* =========================
   RENDER EVENT LIST
   scope: "all" | "upcoming" | "past"
========================= */

function renderEventCard(event) {

    const past = isPastEvent(event);
    const seats = seatsInfo(event);
    const tickets = getTickets(event);
    const allFree = tickets.every(t => Number(t.price) === 0);

    const priceLabel = allFree ? "Free" : `From ${formatPrice(lowestPrice(event))}`;

    let actionLabel = "Get tickets";

    if (past) {
        actionLabel = "View recap";
    } else if (seats.soldOut) {
        actionLabel = "Sold out";
    } else if (allFree) {
        actionLabel = "Reserve seat";
    }

    const seatsClass = seats.soldOut ? "sold-out" : (seats.low ? "low" : "");

    return `

        <article class="event-card${past ? " is-past" : ""}">

            <img
                src="${event.image}"
                alt="${escapeHtml(event.title)}"
                class="event-image"
                loading="lazy"
            >

            <div class="event-body">

                <span class="event-date-badge">
                    ${past ? "Ended · " : ""}${formatEventDate(event.date)}
                </span>

                <h3>
                    <a href="event-detail.html?id=${event.id}">
                        ${escapeHtml(event.title)}
                    </a>
                </h3>

                <p class="event-venue">${escapeHtml(event.venueName)}</p>

                ${(!past && seats.text) ? `<p class="event-seats ${seatsClass}">${seats.text}</p>` : ""}

                <div class="event-footer">

                    ${past ? "<span></span>" : `<span class="event-price">${priceLabel}</span>`}

                    <a class="btn btn-secondary" href="event-detail.html?id=${event.id}">
                        ${actionLabel}
                    </a>

                </div>

            </div>

        </article>

    `;
}

function renderEventList(targetId = "events-list", limit = null, scope = "all") {

    const container = document.getElementById(targetId);

    if (!container || typeof EVENTS === "undefined") {
        return;
    }

    let events = [...EVENTS];

    if (scope === "upcoming") {
        events = events.filter(event => !isPastEvent(event));
    } else if (scope === "past") {
        events = events.filter(isPastEvent);
    }

    events.sort((a, b) =>
        scope === "past"
            ? new Date(b.date) - new Date(a.date)
            : new Date(a.date) - new Date(b.date)
    );

    if (limit) {
        events = events.slice(0, limit);
    }

    if (events.length === 0) {

        container.innerHTML = scope === "past"
            ? `<p class="empty-note">No past events yet.</p>`
            : `<p class="empty-note">No upcoming events right now. Message us on WhatsApp to hear about the next one.</p>`;

        return;
    }

    container.innerHTML = events.map(renderEventCard).join("");
}


/* =========================
   RENDER CALENDAR
========================= */

function renderEventCalendar(targetId = "events-calendar") {

    const container = document.getElementById(targetId);

    if (!container || typeof EVENTS === "undefined") {
        return;
    }

    const now = new Date();

    const year = now.getFullYear();
    const month = now.getMonth();

    const firstDay = new Date(year, month, 1);

    const startWeekday = firstDay.getDay();

    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const eventDays = new Set(

        EVENTS
            .filter(event => {

                const eventDate = new Date(event.date + "T00:00:00");

                return eventDate.getFullYear() === year &&
                    eventDate.getMonth() === month;
            })
            .map(event => new Date(event.date + "T00:00:00").getDate())
    );

    const monthLabel = firstDay.toLocaleDateString("en-KE", {
        month: "long",
        year: "numeric"
    });

    let cells = "";

    for (let i = 0; i < startWeekday; i++) {
        cells += `<div class="calendar-cell calendar-cell-empty"></div>`;
    }

    for (let day = 1; day <= daysInMonth; day++) {

        const hasEvent = eventDays.has(day);

        cells += `
            <div class="calendar-cell${hasEvent ? " calendar-cell-event" : ""}">
                ${day}
                ${hasEvent ? '<span class="calendar-dot"></span>' : ""}
            </div>
        `;
    }

    container.innerHTML = `

        <div class="calendar-header">${monthLabel}</div>

        <div class="calendar-weekdays">
            <span>Sun</span><span>Mon</span><span>Tue</span>
            <span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>
        </div>

        <div class="calendar-grid">${cells}</div>

    `;
}


/* =========================
   RENDER EVENT DETAIL
========================= */

function renderEventDetail() {

    const container = document.getElementById("event-detail");

    if (!container) {
        return;
    }

    const event = getEventFromQuery();

    if (!event) {
        container.innerHTML = `<p class="empty-note">Loading event…</p>`;
        return;
    }

    const past = isPastEvent(event);

    const tickets = getTickets(event);

    if (typeof BUSINESS_CONFIG !== "undefined") {
        document.title = `${event.title} | ${BUSINESS_CONFIG.name}`;
    }

    const mapEmbed = (event.lat && event.lng)
        ? `
            <iframe
                class="event-map"
                loading="lazy"
                title="Venue map"
                src="https://www.openstreetmap.org/export/embed.html?bbox=${event.lng - 0.01}%2C${event.lat - 0.01}%2C${event.lng + 0.01}%2C${event.lat + 0.01}&marker=${event.lat}%2C${event.lng}"
            ></iframe>
        `
        : event.isOnline
        ? `
            <div class="event-online-note">
                This is an online event. The join link will be sent after registration.
            </div>
        `
        : `
            <div class="event-online-note">
                Venue: ${escapeHtml(event.venueName)} ·
                <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.venueName)}" target="_blank" rel="noopener">Open in Maps</a>
            </div>
        `;

    container.innerHTML = `

        <img src="${event.image}" alt="${escapeHtml(event.title)}" class="event-detail-image">

        <span class="event-date-badge">
            ${past ? "Ended · " : ""}${formatEventDate(event.date)} · ${escapeHtml(event.time)}
        </span>

        <h1>${escapeHtml(event.title)}</h1>

        <p class="event-venue">${escapeHtml(event.venueName)}</p>

        <p>${escapeHtml(event.description)}</p>

        ${mapEmbed}

        <div id="event-registration"></div>

    `;

    const registration = document.getElementById("event-registration");

    if (past) {

        registration.innerHTML = `
            <div class="event-ended" role="note">
                This event has ended.
                <a href="index.html#upcoming"><strong>See upcoming events</strong></a>
            </div>
        `;

        return;
    }

    const anyAvailable = tickets.some(t => ticketSeatsLeft(t) > 0);

    if (!anyAvailable) {

        renderWaitlist(registration, event);

        return;
    }

    renderTicketForm(registration, event, tickets);
}


function renderWaitlist(container, event) {

    container.innerHTML = `
        <div class="event-ended" role="note">
            <strong>Sold out.</strong>
            Join the waitlist and we will message you if seats open up.
            <br>
            <button type="button" class="btn btn-secondary" id="waitlist-btn">
                Join waitlist on WhatsApp
            </button>
        </div>
    `;

    document.getElementById("waitlist-btn").addEventListener("click", () => {

        const number = typeof WHATSAPP_NUMBER !== "undefined" ? WHATSAPP_NUMBER : "";

        const text = `Hi, please add me to the waitlist for ${event.title}.`;

        window.open(
            `https://wa.me/${number}?text=${encodeURIComponent(text)}`,
            "_blank"
        );
    });
}


function renderTicketForm(container, event, tickets) {

    const firstAvailable = tickets.findIndex(t => ticketSeatsLeft(t) > 0);

    const options = tickets.map((ticket, index) => {

        const left = ticketSeatsLeft(ticket);

        const soldOut = left === 0;

        const priceText = Number(ticket.price) > 0
            ? formatPrice(ticket.price)
            : "Free";

        let seatsText = "";

        if (soldOut) {
            seatsText = "Sold out";
        } else if (left !== Infinity) {
            seatsText = `${left} left`;
        }

        return `

            <label class="ticket-option${soldOut ? " is-soldout" : ""}">

                <span class="ticket-main">

                    <input
                        type="radio"
                        name="ticket"
                        value="${ticket.id}"
                        ${soldOut ? "disabled" : ""}
                        ${index === firstAvailable ? "checked" : ""}
                    >

                    <span>
                        <strong>${escapeHtml(ticket.name)}</strong>
                        ${ticket.note ? `<small>${escapeHtml(ticket.note)}</small>` : ""}
                    </span>

                </span>

                <span class="ticket-side">
                    <strong>${priceText}</strong>
                    ${seatsText ? `<small>${seatsText}</small>` : ""}
                </span>

            </label>

        `;

    }).join("");

    container.innerHTML = `

        <form class="ticket-form" id="ticket-form">

            <fieldset class="ticket-options">
                <legend>Choose a ticket</legend>
                ${options}
            </fieldset>

            <div class="form-group full">
                <label for="ticket-qty">Number of tickets</label>
                <input type="number" id="ticket-qty" min="1" max="10" value="1" required>
            </div>

            <div class="form-group">
                <label for="reg-name">Full name</label>
                <input type="text" id="reg-name" autocomplete="name" required>
            </div>

            <div class="form-group">
                <label for="reg-phone">Phone number</label>
                <input type="tel" id="reg-phone" placeholder="07XXXXXXXX" autocomplete="tel" required>
            </div>

            <div class="form-group full">
                <label for="reg-email">Email address</label>
                <input type="email" id="reg-email" autocomplete="email">
            </div>

            <div class="form-footer full">
                <button type="submit" class="btn add-to-cart" id="ticket-submit"></button>
            </div>

        </form>

    `;

    const form = container.querySelector("#ticket-form");
    const qtyInput = form.querySelector("#ticket-qty");
    const submitButton = form.querySelector("#ticket-submit");
    const radios = Array.from(form.querySelectorAll('input[name="ticket"]'));

    function selectedTicket() {

        const checked = radios.find(radio => radio.checked);

        return tickets.find(ticket => ticket.id === checked.value);
    }

    function clampQuantity() {

        const left = ticketSeatsLeft(selectedTicket());

        const max = Math.min(10, left === Infinity ? 10 : left);

        qtyInput.max = String(max);

        let qty = parseInt(qtyInput.value, 10);

        if (!qty || qty < 1) {
            qty = 1;
        }

        if (qty > max) {
            qty = max;
        }

        qtyInput.value = String(qty);
    }

    function updateLabel() {

        const ticket = selectedTicket();

        const qty = parseInt(qtyInput.value, 10) || 1;

        const total = Number(ticket.price) * qty;

        submitButton.textContent = total > 0
            ? `Continue to payment — ${formatPrice(total)}`
            : "Reserve free seat";

        form.querySelectorAll(".ticket-option").forEach(option => {
            option.classList.toggle(
                "is-selected",
                option.querySelector("input").checked
            );
        });
    }

    form.addEventListener("change", () => {
        clampQuantity();
        updateLabel();
    });

    qtyInput.addEventListener("input", updateLabel);

    clampQuantity();
    updateLabel();

    form.addEventListener("submit", submitEvent => {

        submitEvent.preventDefault();

        clampQuantity();

        const ticket = selectedTicket();

        const quantity = parseInt(qtyInput.value, 10);

        const attendee = {
            name: form.querySelector("#reg-name").value.trim(),
            phone: form.querySelector("#reg-phone").value.trim(),
            email: form.querySelector("#reg-email").value.trim()
        };

        if (Number(ticket.price) > 0) {

            // Paid ticket: it becomes a cart line item and flows through the
            // same order + M-Pesa checkout as everything else.
            addToCart({
                id: `${event.id}:${ticket.id}`,
                name: `${event.title} — ${ticket.name}`,
                price: ticket.price,
                image: event.image
            }, quantity);

            // Pre-fill the checkout form so the attendee does not type twice.
            try {
                sessionStorage.setItem(ATTENDEE_STORAGE_KEY, JSON.stringify(attendee));
            } catch (error) {
                console.warn("Could not save attendee details:", error);
            }

            window.location.href = "checkout.html";

            return;
        }

        // Free ticket: registration is the whole transaction.
        showFreeConfirmation(container, event, quantity, attendee);

        submitButton.disabled = true;
    });
}


function showFreeConfirmation(container, event, quantity, attendee) {

    container.querySelectorAll(".payment-status").forEach(el => el.remove());

    const box = document.createElement("div");
    box.className = "payment-status success";
    box.setAttribute("role", "status");

    const inner = document.createElement("div");
    inner.className = "payment-status-content";

    const heading = document.createElement("h3");
    heading.textContent = "✓ You're registered";

    const text = document.createElement("p");

    // Sample message. A live setup sends the confirmation from the API.
    text.textContent =
        `${attendee.name}, ${quantity === 1 ? "your seat is" : quantity + " seats are"} ` +
        `reserved for ${event.title}. In a live setup, a confirmation is sent to ` +
        `${attendee.phone}${attendee.email ? " and " + attendee.email : ""}.`;

    inner.appendChild(heading);
    inner.appendChild(text);
    box.appendChild(inner);

    container.appendChild(box);
}


/* =========================
   NEXT EVENT SPOTLIGHT
   A big, eye-catching panel for the soonest upcoming event,
   with a live countdown to its start time (Nairobi time).
========================= */

const EVENT_TIMEZONE_OFFSET = "+03:00"; // EDIT: your events' time zone (Nairobi is UTC+3)

let nextEventTimer = null;

function getNextEvent() {

    return EVENTS
        .filter(event => !isPastEvent(event))
        .sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

/* "9:00 AM – 1:00 PM" -> the start as a real moment in time */
function eventStartTime(event) {

    const match = String(event.time || "").match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);

    let hours = 0;
    let minutes = 0;

    if (match) {
        hours = Number(match[1]);
        minutes = Number(match[2] || 0);
        if (match[3]) {
            hours = (hours % 12) + (match[3].toUpperCase() === "PM" ? 12 : 0);
        }
    }

    const hh = String(hours).padStart(2, "0");
    const mm = String(minutes).padStart(2, "0");

    return new Date(`${event.date}T${hh}:${mm}:00${EVENT_TIMEZONE_OFFSET}`);
}

function formatLongDate(dateStr) {

    return new Date(dateStr + "T00:00:00").toLocaleDateString("en-KE", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    });
}

function seatTotals(event) {

    const tickets = getTickets(event);

    if (tickets.some(t => ticketSeatsLeft(t) === Infinity)) {
        return null;
    }

    const capacity = tickets.reduce((sum, t) => sum + Number(t.capacity || 0), 0);
    const sold = tickets.reduce((sum, t) => sum + Math.min(Number(t.sold || 0), Number(t.capacity || 0)), 0);

    return capacity > 0 ? { capacity, sold, percent: Math.round((sold / capacity) * 100) } : null;
}

function renderNextEvent(targetId = "next-event") {

    const container = document.getElementById(targetId);

    if (!container || typeof EVENTS === "undefined") {
        return;
    }

    if (nextEventTimer) {
        clearInterval(nextEventTimer);
        nextEventTimer = null;
    }

    const event = getNextEvent();

    if (!event) {
        container.hidden = true;
        container.innerHTML = "";
        return;
    }

    container.hidden = false;

    const seats = seatsInfo(event);
    const totals = seatTotals(event);
    const tickets = getTickets(event);
    const allFree = tickets.every(t => Number(t.price) === 0);
    const priceLabel = allFree ? "Free" : `From ${formatPrice(lowestPrice(event))}`;

    let actionLabel = allFree ? "Reserve your seat" : "Get your ticket";
    if (seats.soldOut) {
        actionLabel = "Join the waiting list";
    }

    const link = `event-detail.html?id=${encodeURIComponent(event.id)}`;

    container.innerHTML = `

        <article class="next-event-card">

            <a class="next-event-media" href="${link}" tabindex="-1" aria-hidden="true">
                <img src="${event.image}" alt="">
                <span class="next-event-flag"><span class="next-event-pulse"></span>Next up</span>
            </a>

            <div class="next-event-body">

                <p class="next-event-when" data-next-when>${formatLongDate(event.date)}</p>

                <h2 class="next-event-title">
                    <a href="${link}">${escapeHtml(event.title)}</a>
                </h2>

                <p class="next-event-desc">${escapeHtml(event.description || "")}</p>

                <ul class="next-event-facts">
                    <li><span aria-hidden="true">🕘</span> ${escapeHtml(event.time || "")}</li>
                    <li><span aria-hidden="true">${event.isOnline ? "💻" : "📍"}</span> ${escapeHtml(event.venueName || "")}</li>
                </ul>

                <div class="next-event-countdown" data-countdown role="timer" aria-label="Time until the event starts">
                    <div><strong data-unit="days">0</strong><span>days</span></div>
                    <div><strong data-unit="hours">00</strong><span>hrs</span></div>
                    <div><strong data-unit="minutes">00</strong><span>min</span></div>
                    <div><strong data-unit="seconds">00</strong><span>sec</span></div>
                </div>

                ${totals ? `
                    <div class="next-event-seats${seats.low ? " is-low" : ""}${seats.soldOut ? " is-full" : ""}">
                        <div class="next-event-bar"><span style="width:${totals.percent}%"></span></div>
                        <p>${seats.soldOut ? "Sold out" : `${totals.percent}% booked · ${seats.text}`}</p>
                    </div>
                ` : ""}

                <div class="next-event-cta">
                    <a class="btn next-event-btn" href="${link}">${actionLabel} &rarr;</a>
                    <span class="next-event-price">${priceLabel}</span>
                </div>

            </div>

        </article>

    `;

    const start = eventStartTime(event);
    const countdown = container.querySelector("[data-countdown]");
    const when = container.querySelector("[data-next-when]");
    const units = {};

    countdown.querySelectorAll("[data-unit]").forEach(el => { units[el.dataset.unit] = el; });

    function tick() {

        const ms = start.getTime() - Date.now();

        if (ms <= 0) {
            countdown.innerHTML = `<p class="next-event-live"><span class="next-event-pulse"></span>Happening today</p>`;
            when.textContent = "Today";
            clearInterval(nextEventTimer);
            nextEventTimer = null;
            return;
        }

        const totalSeconds = Math.floor(ms / 1000);
        const days = Math.floor(totalSeconds / 86400);

        units.days.textContent = days;
        units.hours.textContent = String(Math.floor(totalSeconds / 3600) % 24).padStart(2, "0");
        units.minutes.textContent = String(Math.floor(totalSeconds / 60) % 60).padStart(2, "0");
        units.seconds.textContent = String(totalSeconds % 60).padStart(2, "0");

        const calendarDays = Math.round(
            (new Date(event.date + "T00:00:00") - new Date(todayISO() + "T00:00:00")) / 86400000
        );
        const prefix = calendarDays <= 0 ? "Today" : (calendarDays === 1 ? "Tomorrow" : `In ${calendarDays} days`);
        when.textContent = `${prefix} · ${formatLongDate(event.date)}`;
    }

    tick();

    if (countdown.querySelector("[data-unit]")) {
        nextEventTimer = setInterval(tick, 1000);
    }
}


/* =========================
   INITIALIZE
========================= */

function renderEventsOnPage() {

    if (document.getElementById("next-event")) {
        renderNextEvent("next-event");
    }

    if (document.getElementById("events-list")) {
        renderEventList("events-list");
    }

    if (document.getElementById("upcoming-events-list")) {
        renderEventList("upcoming-events-list", null, "upcoming");
    }

    if (document.getElementById("past-events-list")) {
        renderEventList("past-events-list", null, "past");
    }

    if (document.getElementById("featured-events-list")) {
        renderEventList("featured-events-list", 2, "upcoming");
    }

    if (document.getElementById("events-calendar")) {
        renderEventCalendar("events-calendar");
    }

    if (document.getElementById("event-detail")) {
        renderEventDetail();
    }
}

document.addEventListener("DOMContentLoaded", renderEventsOnPage);
