/* =====================================================================
   ABI ESTATES - SITE SETTINGS (site-config.js)

   ★ Change company details and menu links HERE. core.js copies them into
   every page (menus, footers, Contact page, map), so nothing else needs
   editing. The same text is also written in the HTML, so pages still
   read correctly while loading or without JavaScript.
   ===================================================================== */

window.SITE_CONFIG = {
    brand: "ABI Estates",
    // Local backend origin. Change this to the deployed API host when publishing.
    apiBaseUrl: "http://localhost:5000",

    // PLACEHOLDERS: replace the phone number and street address with your real details
    email: "hello@abiestates.in",
    phone: "+91 44 0000 0000",
    phoneLink: "+914400000000",            // same number without spaces (tap-to-call)
    addressLines: ["Adyar, Chennai 600020", "Tamil Nadu, India"],
    hours: "Monday – Saturday · 9:00 am – 6:00 pm",
    hoursClosed: "Sunday · Closed",
    mapSearch: "Adyar, Chennai, Tamil Nadu",  // what Google Maps shows on the Contact page

    // Main menu. "path" starts from the website's main folder.
    navigation: [
        { id: "about",      label: "About",        path: "PAGES/about/" },
        { id: "search",     label: "Find a home",  path: "PAGES/search/" },
        { id: "properties", label: "Properties",   path: "PAGES/properties/" },
        { id: "approach",   label: "Our approach", path: "PAGES/approach/" },
        { id: "journal",    label: "Blogs",        path: "PAGES/journal/" },
        { id: "contact",    label: "Contact",      path: "PAGES/contact/" }
    ],

    // The highlighted button at the end of the menu
    menuButton: { label: "Arrange a viewing", path: "PAGES/contact/#enquiry" },

    // Links in the home page footer (ids from the menu above)
    footerLinks: ["properties", "approach", "contact"],

    // FLASH OFFER: the "🔥 FLASH OFFER" tab on the right of every page and its popup.
    // core.js (part 12) builds it. The home's name, place, photo, size and normal
    // price come from properties-data.js (the home with this "propertySlug").
    // SAMPLE OFFER: change the saving, offer price, perks and end date to a real offer.
    flashOffer: {
        show: true,                                   // false = hide the flash offer on every page
        propertySlug: "the-solstice-penthouse-omr",   // which home is on offer (a "slug" from properties-data.js)
        saving: "₹45 L",                              // shown in the round badge: "SAVE ₹45 L"
        offerPrice: "₹6.75 Cr",                       // the new price (the old price is crossed out)
        headline: "Sky-high living, at a grounded price.",
        perks: [
            "Zero floor-rise charges",
            "Two covered car parks included",
            "Stamp duty and registration guidance"
        ],
        endsOn: "2026-12-31",                         // last day of the offer (year-month-day). After it, the offer hides itself.
        note: "Limited residences at this price. Full terms shared on enquiry."
    },

    // LAUNCH OFFER: the second card in the home page "Special offers" section.
    // These are the same details as the promo popup in index.html (part 10).
    // PLACEHOLDER DETAILS: if you change them, change the popup too.
    launchOffer: {
        show: true,
        label: "Launch offer",
        name: "Signature Residences",
        place: "Adyar",
        homes: "3 & 4 BHK flats",
        oldPrice: "₹19,500 / sq.ft.",                 // ABI regular price (crossed out)
        offerPrice: "₹18,900 / sq.ft.",               // ABI launch price
        note: "Limited time period offer",
        image: "chennai-hiranandani-parks-800.webp"   // a file name from the IMAGES folder
    },

    // AFFORDABLE HOMES: homes at or below this price get a green "Under ₹2 Cr"
    // badge, and their own "Under ₹2 Cr" tab in the home page collection.
    // The number is in crore (2 = ₹2 Cr). Change it to move the limit.
    affordableLimitCr: 2,

    // CUSTOMER REVIEWS: the "What Our Customers Say" section on the home page.
    // ★ Only add REAL reviews from real customers (with their permission).
    //   Never invent a review or a rating.
    // While this list is empty, the section shows a short "reviews coming soon" note.
    // Copy this example for each review (photo is optional, a file name from IMAGES):
    //   { name: "Customer name", place: "Adyar", rating: 5, text: "What they said.", photo: "" },
    customerReviews: []
};
