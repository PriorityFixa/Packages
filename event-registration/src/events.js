/* ---------- Your events. EDIT this file, then deploy again. ----------
   id         short word, no spaces. It is part of the poster link, so don't change it once shared.
   starts/ends  Kenya time, "YYYY-MM-DD HH:MM". Registration closes when the event starts.
   price      whole Kenya shillings. 0 = free registration, no M-Pesa.
   capacity   places for that ticket type. sold = places already taken elsewhere, e.g. on the website.
   admits     optional: how many people one ticket lets in, e.g. 5 for a team ticket. Normally 1.
   reminders  optional, per event. How long before the start to remind people:
              "7d" = 7 days, "3h" = 3 hours, "30m" = 30 minutes. As many as you like.
   link       optional, e.g. the Zoom link. Only people with a confirmed ticket see it.
   image      optional, a file name in public/images. Without one, the logo is shown.
   active: false hides an event or ticket type. */

export default {
    currency: "KES",
    logo: "logo.jpg",

    // Used by every event that has no "reminders" line of its own.
    reminders: ["7d", "1d", "3h"],

    events: [
        {
            id: "voice",
            title: "Finding Your Voice workshop",
            starts: "2027-01-12 18:00", ends: "2027-01-12 20:30",
            venue: "Online (Zoom)",
            description: "Public speaking fundamentals for first-time speakers.",
            tickets: [
                { id: "rsvp", name: "Free RSVP", price: 0, capacity: 100, sold: 61 }
            ]
        },
        {
            id: "retreat",
            title: "Team Offsite: Building Trust",
            starts: "2027-02-20 08:30", ends: "2027-02-20 16:00",
            venue: "Lake Naivasha Resort",
            description: "A guided full-day retreat for leadership teams.",
            tickets: [
                { id: "single", name: "Single seat", price: 10, capacity: 40, sold: 31 },
                { id: "team", name: "Team of five", price: 10, admits: 5, capacity: 8, sold: 3 }
            ]
        },
        {
            id: "summit",
            title: "Leadership Summit 2027",
            starts: "2027-03-18 09:00", ends: "2027-03-18 13:00",
            venue: "Sarit Centre, Nairobi",
            description: "Leading through change: panels and a live Q&A.",
            tickets: [
                { id: "early", name: "Early bird", price: 10, capacity: 50, sold: 50 },
                { id: "standard", name: "Standard", price: 10, capacity: 200, sold: 143 },
                { id: "vip", name: "VIP", price: 10, capacity: 30, sold: 22 }
            ]
        }
    ]
};
