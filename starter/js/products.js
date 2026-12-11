/* =========================================================
   SAMPLE PRODUCT CATALOGUE
   Sessions, courses, downloads and bookings for a speaker, coach
   or trainer. Replace with a fetch to the real API once it exists.
   Prices here are only a fallback. The real prices are in the Worker's CATALOGUE
   and are loaded by js/catalogue.js when the page opens.
========================================================= */

const PRODUCTS = [

    {
        id: "prod-coaching-1on1",
        type: "1:1 session",
        name: "1:1 coaching session (60 min)",
        price: 4500,
        image: "https://picsum.photos/seed/coaching1/600/400",
        description: "A focused hour on one specific challenge you're facing right now, in person or over video call."
    },

    {
        id: "prod-leadership-course",
        type: "Video course",
        name: "Leadership masterclass",
        price: 6000,
        image: "https://picsum.photos/seed/coaching2/600/400",
        description: "Six self-paced modules on leading through change, with worksheets and a private community group."
    },

    {
        id: "prod-workbook-pdf",
        type: "PDF download",
        name: "Speaking exercises workbook",
        price: 1200,
        image: "https://picsum.photos/seed/workbook/600/400",
        description: "A printable workbook of short exercises for clearer, more confident speaking."
    },

    {
        id: "prod-book-signed",
        type: "Book",
        name: "Signed copy — \"Finding Your Voice\"",
        price: 1800,
        image: "https://picsum.photos/seed/coaching3/600/400",
        description: "A signed print copy of the book, shipped anywhere in Kenya."
    },

    {
        id: "prod-team-workshop",
        type: "Team workshop",
        name: "Team workshop (half-day)",
        price: 45000,
        image: "https://picsum.photos/seed/coaching4/600/400",
        description: "An on-site half-day workshop for teams of up to 20 people, on communication and trust."
    },

    {
        id: "prod-keynote-deposit",
        type: "Booking deposit",
        name: "Keynote booking deposit",
        price: 10000,
        image: "https://picsum.photos/seed/keynote/600/400",
        description: "Secure a date for a keynote at your event. The deposit comes off the full fee."
    }

];
