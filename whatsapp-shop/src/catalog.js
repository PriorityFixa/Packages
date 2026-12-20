/* ---------- What WhatsApp Shop sells. EDIT to match your business. ----------
   Prices are whole Kenya shillings. A ticket with price 0 is a free registration (no M-Pesa).
   Event tickets: capacity = seats for that ticket type, sold = seats already sold elsewhere
   (e.g. on the website) before WhatsApp Shop started. Seats sold here are counted automatically.
   Add  active: false  to an item, event or ticket to stop selling it.
   Pictures: put a photo (JPG or PNG, under 5 MB) in the public/images folder and add
     image: "photo-name.jpg"   to the item or event. Without one, the logo is shown.
   After editing, deploy again (git push, or `npm run deploy`). */

export default {
    currency: "KES",
    logo: "logo.jpg",   // public/images/logo.jpg, shown on the welcome message

    products: [
        { id: "prod-coaching-1on1", name: "1:1 coaching session", price: 10,
          description: "60 minutes on one challenge, in person or video" },
        { id: "prod-leadership-course", name: "Leadership masterclass", price: 10,
          description: "Six self-paced video modules with worksheets" },
        { id: "prod-workbook-pdf", name: "Speaking workbook (PDF)", price: 10,
          description: "Printable exercises for confident speaking" },
        { id: "prod-book-signed", name: "Signed book", price: 10,
          description: "\"Finding Your Voice\", shipped anywhere in Kenya" },
        { id: "prod-team-workshop", name: "Team workshop (half-day)", price: 10,
          description: "On-site workshop for teams of up to 20" },
        { id: "prod-keynote-deposit", name: "Keynote booking deposit", price: 10,
          description: "Secures your date; comes off the full fee" }
    ],

    events: [
        {
            id: "evt-voice-workshop-2027",
            title: "Finding Your Voice workshop",
            date: "2027-01-12",
            time: "6:00 PM - 8:30 PM",
            venue: "Online (Zoom)",
            description: "Public speaking fundamentals for first-time speakers.",
            tickets: [
                { id: "rsvp", name: "Free RSVP", price: 0, capacity: 100, sold: 61 }
            ]
        },
        {
            id: "evt-team-retreat-2027",
            title: "Team Offsite: Building Trust",
            date: "2027-02-20",
            time: "8:30 AM - 4:00 PM",
            venue: "Lake Naivasha Resort",
            description: "A guided full-day retreat for leadership teams.",
            tickets: [
                { id: "single", name: "Single seat", price: 10, capacity: 40, sold: 31 },
                { id: "team", name: "Team of five", price: 10, capacity: 8, sold: 3 }
            ]
        },
        {
            id: "evt-leadership-summit-2027",
            title: "Leadership Summit 2027",
            date: "2027-03-18",
            time: "9:00 AM - 1:00 PM",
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
