/* =========================================================
   SAMPLE PRODUCT CATALOGUE
   Sessions, courses, downloads and bookings for a speaker, coach
   or trainer. Replace with a fetch to the real API once it exists.
   Prices here are only a fallback. The real prices are in the Worker's CATALOGUE
   and are loaded by js/catalogue.js when the page opens.
   Photos: free stock photos from Pexels (pexels.com), free to use.
========================================================= */

const PRODUCTS = [

    {
        id: "prod-coaching-1on1",
        type: "1:1 session",
        name: "1:1 coaching session (60 min)",
        price: 10,
        image: "https://images.pexels.com/photos/5711123/pexels-photo-5711123.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop",
        description: "A focused hour on one specific challenge you're facing right now, in person or over video call."
    },

    {
        id: "prod-leadership-course",
        type: "Video course",
        name: "Leadership masterclass",
        price: 10,
        image: "https://images.pexels.com/photos/4492194/pexels-photo-4492194.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop",
        description: "Six self-paced modules on leading through change, with worksheets and a private community group."
    },

    {
        id: "prod-workbook-pdf",
        type: "PDF download",
        name: "Speaking exercises workbook",
        price: 10,
        image: "https://images.pexels.com/photos/34079281/pexels-photo-34079281.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop",
        description: "A printable workbook of short exercises for clearer, more confident speaking."
    },

    {
        id: "prod-book-signed",
        type: "Book",
        name: "Signed copy — \"Finding Your Voice\"",
        price: 10,
        image: "https://images.pexels.com/photos/11113446/pexels-photo-11113446.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop",
        description: "A signed print copy of the book, shipped anywhere in Kenya."
    },

    {
        id: "prod-team-workshop",
        type: "Team workshop",
        name: "Team workshop (half-day)",
        price: 10,
        image: "https://images.pexels.com/photos/7495606/pexels-photo-7495606.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop",
        description: "An on-site half-day workshop for teams of up to 20 people, on communication and trust."
    },

    {
        id: "prod-keynote-deposit",
        type: "Booking deposit",
        name: "Keynote booking deposit",
        price: 10,
        image: "https://images.pexels.com/photos/34774320/pexels-photo-34774320.jpeg?auto=compress&cs=tinysrgb&w=600&h=400&fit=crop",
        description: "Secure a date for a keynote at your event. The deposit comes off the full fee."
    }

];
