/* =====================================================================
   KNOWLEDGE SERVICE (backend/services/knowledge.service.js)

   The company facts the AI assistant may use. Nothing here is made up:
      1. SITE DETAILS - read from JS/site-config.js (contact details, flash offer)
      2. COMPANY TEXT - copied from the About, Our approach and Contact pages
   The homes themselves are searched with property.service.js.
   After changing site-config.js or the text below, restart the server.
   ===================================================================== */
const fs = require("fs");
const path = require("path");
const vm = require("vm");


/* ---------- 1. SITE DETAILS ----------
   site-config.js is a browser file (it sets window.SITE_CONFIG),
   so it is run once in a small sandbox to read its values. */
function readSiteConfig() {
    const code = fs.readFileSync(path.join(__dirname, "..", "..", "JS", "site-config.js"), "utf8");
    const sandbox = { window: {} };
    vm.runInNewContext(code, sandbox);
    return sandbox.window.SITE_CONFIG;
}

const siteConfig = readSiteConfig();

// The flash offer, but only while it is switched on and not past its last day
function getActiveOffer() {
    const offer = siteConfig.flashOffer;
    if (!offer || !offer.show) {
        return null;
    }
    const lastMoment = new Date(offer.endsOn + "T23:59:59");
    if (lastMoment.getTime() < Date.now()) {
        return null;
    }
    return offer;
}

function contactText() {
    const lines = [
        "Company name on the website: " + siteConfig.brand,
        "Email: " + siteConfig.email,
        "Office: " + siteConfig.addressLines.join(", "),
        "Opening hours: " + siteConfig.hours + ". " + siteConfig.hoursClosed,
        "Enquiry form: on the Contact page (PAGES/contact/#enquiry), or in this chat"
    ];
    // The phone number in site-config.js is still a placeholder ("0000 0000"), so it is not shared.
    // When a real number is added there, the assistant starts sharing it automatically.
    if (siteConfig.phone && siteConfig.phone.indexOf("0000 0000") === -1) {
        lines.push("Phone: " + siteConfig.phone);
    } else {
        lines.push("Phone: not published - point people to email, the enquiry form or this chat instead.");
    }
    return lines.join("\n");
}

// homeName = the name of the home on offer (looked up by the chat service)
function offerText(homeName, homePrice) {
    const offer = getActiveOffer();
    if (!offer) {
        return "There are no current offers or discounts.";
    }
    return [
        "FLASH OFFER (shown on every page of the website as the \"FLASH OFFER\" tab)",
        "Home: " + homeName + " (slug=" + offer.propertySlug + "). Use get_property_details for its full details.",
        "Normal price: " + homePrice + ". Flash offer price: " + offer.offerPrice + " (save " + offer.saving + ").",
        "Perks: " + offer.perks.join("; "),
        "Last day of the offer: " + offer.endsOn + ".",
        "Note: " + offer.note,
        "This is the ONLY offer or discount. No other home has a discount."
    ].join("\n");
}


/* ---------- 2. COMPANY TEXT (from the About, Our approach and Contact pages) ---------- */
const companyText = [
    "ABOUT (About page)",
    "- ABI Estates helps people find homes across Chennai, from a carefully selected collection, with clear information and room to make their own decision.",
    "- Values: listen with care, share with clarity, respect every choice (the decision always belongs to the buyer).",
    "- Rooted in Chennai: a local perspective on the character of each neighbourhood.",
    "",
    "SERVICES AND APPROACH (Our approach page)",
    "- Considered selection: each home is chosen for its setting, design and day-to-day comfort.",
    "- Personal guidance: from the first questions to arranging a visit, each step explained in clear terms.",
    "- Details that matter: layout, light, ventilation, storage, access and neighbourhood details.",
    "",
    "BOOKING PROCESS AND SITE VISITS (Our approach and Contact pages)",
    "1. Tell us what matters: areas, spaces and everyday details (no need to have every answer at the start).",
    "2. Explore a focused shortlist of homes that fit the brief, with the information to compare them.",
    "3. See the details in person: a private viewing of the residences on your shortlist.",
    "4. Choose your next step: when a home feels right, ABI Estates explains the next steps and who to speak with.",
    "- Site visits and office visits are by appointment. To book one, the visitor sends an enquiry (this chat can show the form) or uses the Contact page form; the team then plans a time that suits.",
    "",
    "NOT ON THE WEBSITE (say you don't have this information and offer to pass the question to the team):",
    "- Payment plans, home loans, booking amounts, RERA numbers, floor plans, exact addresses, builder names, maintenance charges, and any amenity not listed in a home's highlights."
].join("\n");

module.exports = {
    siteConfig: siteConfig,
    getActiveOffer: getActiveOffer,
    contactText: contactText,
    offerText: offerText,
    companyText: companyText
};
