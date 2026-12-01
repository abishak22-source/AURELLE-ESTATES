/* =====================================================================
   SMART ANSWER SERVICE (backend/services/smart-answer.service.js)

   Understands a customer's message and answers it from the REAL data:
   the homes in JS/properties-data.js, the company details in
   site-config.js and the FAQ in backend/data/faq.js.
   It works without the AI key, and it is also used when the AI is
   busy or fails, so the chat always gives a useful answer.

      1. WORDS        - fixes spelling, turns Tamil and Tanglish into English
      2. UNDERSTAND   - finds BHK, budget, area, type, status, timeline...
      3. CUSTOMER     - remembers what the customer wants in this chat
      4. FAQ SEARCH   - finds the FAQ answer closest to the question
      5. ANSWERS      - property search, amenities, greetings, FAQ, ...
      6. MAIN         - answer(messages, customer): picks the right answer

   Nothing is invented: every home, price and amenity comes from the data.
   ===================================================================== */
const faq = require("../data/faq.js");
const knowledge = require("./knowledge.service.js");
const properties = require("./property.service.js");
const { propertyListings } = require("../../JS/properties-data.js");


/* ---------- 1. WORDS ---------- */

// Tamil words -> English (Tamil words are replaced as text, longest first)
const TAMIL_WORDS = [
    ["வணக்கம்", "hello"], ["நன்றி", "thanks"], ["வீடுகள்", "homes"], ["வீடு", "home"],
    ["அடுக்குமாடி", "apartment"], ["பிளாட்", "flat"], ["மனை", "plot"], ["நிலம்", "plot"],
    ["விலை", "price"], ["எவ்வளவு", "how much"], ["கடன்", "loan"], ["ஆவணங்கள்", "documents"],
    ["ஆவணம்", "document"], ["பதிவு", "registration"], ["எங்கே", "where"], ["இடம்", "location"],
    ["இருக்கிறதா", "available"], ["இருக்கா", "available"], ["உள்ளதா", "available"],
    ["வேண்டும்", "want"], ["வாங்க", "buy"], ["பார்க்க", "visit"], ["லட்சம்", "lakh"],
    ["கோடி", "crore"], ["பார்க்கிங்", "parking"], ["வசதிகள்", "amenities"], ["தயார்", "ready"]
];

// Tanglish, short forms and common spellings -> one simple English word
const WORD_MAP = {
    veedu: "home", vidu: "home", veed: "home", veedugal: "homes", veedukal: "homes",
    vilai: "price", evlo: "how much", evalo: "how much", yevlo: "how much", evvalavu: "how much",
    kadan: "loan", enga: "where", engey: "where", engae: "where",
    irukka: "available", iruka: "available", irukkuma: "available", irukuma: "available",
    irukudha: "available", irukkudha: "available", irukku: "available", iruku: "available",
    kidaikuma: "available", kidaikkuma: "available",
    venum: "want", vendum: "want", veanum: "want",
    vaanganum: "buy", vanganum: "buy", vaanga: "buy", vanga: "buy",
    paakanum: "visit", parkanum: "visit", paakka: "visit", paarkanum: "visit", paaka: "visit",
    nandri: "thanks", vanakkam: "hello", vanakam: "hello", namaste: "hello",
    kammi: "cheap", kuraivana: "cheap", kuraiva: "cheap",
    manai: "plot", nilam: "plot", kodi: "crore", latcham: "lakh", latsam: "lakh",
    kulla: "under", pakkam: "near", kitta: "near", thani: "independent",
    lakhs: "lakh", lacs: "lakh", lac: "lakh", lak: "lakh", laks: "lakh", lks: "lakh", lkh: "lakh",
    crores: "crore", cr: "crore", crs: "crore",
    appartment: "apartment", appartments: "apartments", apt: "apartment", apts: "apartments",
    bhks: "bhk", pls: "please", plz: "please", u: "you", ur: "your", wat: "what", wht: "what",
    abt: "about", thx: "thanks", ty: "thanks", tq: "thanks", tnx: "thanks", thanku: "thanks",
    thankyou: "thanks", thank: "thanks", hii: "hi", hai: "hi", hiii: "hi", helo: "hello",
    hellow: "hello", okay: "ok", oke: "ok", k: "ok", seri: "ok", sari: "ok", aama: "yes", aamam: "yes",
    haan: "yes", yeah: "yes", yep: "yes", ya: "yes", venam: "no", vendam: "no", nope: "no"
};

// Words that do not change the meaning of a question
const STOP_WORDS = ["i", "me", "my", "mine", "we", "our", "you", "your", "the", "a", "an", "is", "are",
    "am", "was", "were", "be", "been", "do", "does", "did", "can", "could", "will", "would", "shall",
    "should", "may", "might", "to", "of", "in", "on", "for", "at", "by", "with", "about", "from", "and",
    "or", "it", "its", "this", "that", "these", "those", "there", "here", "please", "kindly", "tell",
    "know", "let", "give", "get", "some", "what", "which", "sir", "madam", "mam", "also", "so", "then",
    "just", "really", "very", "much", "us", "ah", "da", "la", "pa", "ji"];

// Words with the same meaning count as one idea when comparing questions
const CONCEPTS = {
    home: ["home", "homes", "house", "houses", "flat", "flats", "apartment", "apartments", "property", "properties", "unit", "units", "residence", "listing", "listings"],
    price: ["price", "prices", "cost", "costs", "rate", "rates", "pricing", "expensive", "cheap", "cheapest", "costly", "amount"],
    available: ["available", "availability", "have", "has", "got", "options", "option", "any"],
    show: ["show", "list", "see", "display", "view"],
    want: ["want", "need", "looking", "searching", "interested", "require", "buy", "buying", "purchase", "purchasing"],
    location: ["location", "locations", "area", "areas", "place", "places", "locality", "where", "cover", "located"],
    loan: ["loan", "loans", "mortgage", "finance", "financing"],
    document: ["document", "documents", "docs", "papers", "paperwork", "paper"],
    register: ["register", "registration", "registry", "registering", "registered"],
    visit: ["visit", "visits", "visiting", "viewing", "tour"],
    book: ["book", "booking", "reserve", "reservation"],
    contact: ["contact", "call", "phone", "number", "mobile", "reach", "email", "mail"],
    talk: ["talk", "speak", "connect", "callback"],
    person: ["consultant", "agent", "executive", "person", "human", "someone", "team", "representative", "staff", "advisor", "expert"],
    company: ["company", "firm", "business", "organisation", "organization"],
    amenity: ["amenities", "amenity", "facilities", "facility", "features"],
    size: ["size", "sizes", "sqft", "sq", "square", "feet", "ft", "big", "carpet"]
};
const CONCEPT_OF = {};
Object.keys(CONCEPTS).forEach(function (concept) {
    CONCEPTS[concept].forEach(function (word) {
        CONCEPT_OF[word] = concept;
    });
});

// How many changes turn word a into word b ("adayar" -> "adyar" = 1)
function editDistance(a, b) {
    const rows = [];
    for (let i = 0; i <= a.length; i++) {
        rows.push([i]);
    }
    for (let j = 1; j <= b.length; j++) {
        rows[0][j] = j;
    }
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            let cost = 1;
            if (a[i - 1] === b[j - 1]) {
                cost = 0;
            }
            rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
        }
    }
    return rows[a.length][b.length];
}

// All the words the assistant knows (filled in part 4, once the FAQ is read)
const VOCABULARY = {};

// A misspelt word -> the closest known word ("properites" -> "properties")
function fixSpelling(word) {
    if (word.length < 4 || VOCABULARY[word] || WORD_MAP[word] || !/^[a-z]+$/.test(word)) {
        return word;
    }
    let allowed = 1;
    if (word.length >= 7) {
        allowed = 2;
    }
    let best = word;
    let bestDistance = allowed + 1;
    Object.keys(VOCABULARY).forEach(function (known) {
        if (Math.abs(known.length - word.length) > allowed) {
            return;
        }
        const distance = editDistance(word, known);
        if (distance < bestDistance) {
            best = known;
            bestDistance = distance;
        }
    });
    return best;
}

// "Evlo price for 2bhk in OMR??" -> "how much price for 2 bhk in omr"
function normalise(text, fixTypos) {
    let clean = String(text || "").toLowerCase();
    TAMIL_WORDS.forEach(function (pair) {
        clean = clean.split(pair[0]).join(" " + pair[1] + " ");
    });
    clean = clean.replace(/₹/g, " ").replace(/\brs\.?/g, " ");
    clean = clean.replace(/(\d),(?=\d)/g, "$1");                 // 50,00,000 -> 5000000
    clean = clean.replace(/(\d)([a-z])/g, "$1 $2");              // 60l -> 60 l, 2bhk -> 2 bhk
    clean = clean.replace(/\.(?!\d)/g, " ");                      // keep 1.5, remove full stops
    clean = clean.replace(/[^a-z0-9.\s']/g, " ").replace(/'/g, "");

    const words = clean.split(/\s+/).filter(function (word) { return word !== ""; });
    const result = [];
    words.forEach(function (word, index) {
        let next = word;
        const afterNumber = index > 0 && /^\d/.test(words[index - 1]);
        if (afterNumber && next === "l") {
            next = "lakh";                                        // "60 l" -> "60 lakh"
        } else if (WORD_MAP[next]) {
            next = WORD_MAP[next];
        } else if (fixTypos) {
            next = fixSpelling(next);
            if (WORD_MAP[next]) {
                next = WORD_MAP[next];
            }
        }
        result.push(next);
    });
    return result.join(" ");
}


/* ---------- 2. UNDERSTAND ---------- */

// The display name of each area code
const AREA_LABELS = {
    adyar: "Adyar", ecr: "ECR", nungambakkam: "Nungambakkam", omr: "OMR", "besant-nagar": "Besant Nagar",
    kilpauk: "Kilpauk", kotturpuram: "Kotturpuram", alwarpet: "Alwarpet", mylapore: "Mylapore"
};
function areaLabel(code) {
    return AREA_LABELS[code] || code.replace(/-/g, " ");
}

// Names customers use for each area (more are added from the homes' addresses in rebuild())
const BASE_AREA_ALIASES = [
    ["omr", "omr"], ["old mahabalipuram road", "omr"], ["rajiv gandhi salai", "omr"], ["it corridor", "omr"],
    ["ecr", "ecr"], ["east coast road", "ecr"],
    ["besant nagar", "besant-nagar"], ["besantnagar", "besant-nagar"], ["elliots beach", "besant-nagar"],
    ["adyar", "adyar"], ["adayar", "adyar"], ["mylapore", "mylapore"], ["mylapur", "mylapore"],
    ["nungambakkam", "nungambakkam"], ["nungambakam", "nungambakkam"], ["kotturpuram", "kotturpuram"],
    ["alwarpet", "alwarpet"], ["kilpauk", "kilpauk"]
];
const AREA_ALIASES = [];   // filled by rebuild(): the list above + every place in the homes

// Chennai places and other cities where we have NO homes (so we can say so clearly)
const OTHER_PLACES = ["velachery", "tambaram", "anna nagar", "t nagar", "tnagar", "porur", "guindy",
    "medavakkam", "pallikaranai", "chromepet", "ambattur", "avadi", "vadapalani", "ashok nagar",
    "kk nagar", "egmore", "perambur", "madipakkam", "saidapet", "pallavaram", "poonamallee",
    "valasaravakkam", "virugambakkam", "mogappair", "kolathur", "villivakkam", "thiruvanmiyur",
    "teynampet", "urapakkam", "guduvanchery", "vandalur", "manapakkam", "ramapuram", "nanganallur",
    "adambakkam", "selaiyur", "perumbakkam", "bangalore", "bengaluru", "coimbatore", "madurai",
    "trichy", "salem", "hyderabad", "mumbai", "pune", "delhi", "kochi", "pondicherry", "puducherry",
    "vellore", "tirunelveli"];

const TYPE_PLURALS = {
    apartment: "apartments", villa: "villas", penthouse: "penthouses",
    "independent-house": "independent houses", plot: "plots"
};
const NUMBER_WORDS = { one: 1, single: 1, two: 2, three: 3, four: 4, five: 5 };

// Amenities a customer may ask about, and the word searched in each home's highlights
const AMENITIES = [
    { words: ["parking", "car park"], search: "parking", label: "covered car parking" },
    { words: ["pool", "swimming"], search: "pool", label: "a pool" },
    { words: ["security", "cctv", "guard"], search: "security", label: "24x7 security" },
    { words: ["power backup", "generator", "backup"], search: "power backup", label: "power backup" },
    { words: ["lift", "elevator"], search: "lift", label: "a lift" },
    { words: ["garden", "lawn"], search: "garden", label: "a garden" },
    { words: ["terrace", "rooftop"], search: "terrace", label: "a terrace" },
    { words: ["gym", "fitness"], search: "gym", label: "a gym" },
    { words: ["clubhouse", "club house"], search: "club", label: "a clubhouse" },
    { words: ["play area", "playground"], search: "play area", label: "a play area" },
    { words: ["modular kitchen"], search: "modular kitchen", label: "a modular kitchen" },
    { words: ["air conditioning", "vrv", "air conditioned"], search: "air conditioning", label: "air conditioning" },
    { words: ["rainwater"], search: "rainwater", label: "rainwater harvesting" },
    { words: ["pooja room", "puja room", "pooja"], search: "pooja", label: "a pooja room" }
];

// Home names, so "tell me about the banyan house" finds that home
const HOME_NAMES = [];   // filled by rebuild()

function has(text, pattern) {
    return pattern.test(text);
}
function contains(text, phrase) {
    return (" " + text + " ").indexOf(" " + phrase + " ") !== -1;
}

// "60 lakh" -> 60, "1.5 crore" -> 150, "5000000" -> 50 (all in lakh)
function toLakh(amount, unit) {
    const number = parseFloat(amount);
    if (unit === "crore") {
        return Math.round(number * 100 * 10) / 10;
    }
    if (unit === "lakh") {
        return number;
    }
    if (number >= 100000) {
        return Math.round(number / 100000 * 10) / 10;   // a full rupee amount
    }
    return null;
}

// Budget: { minLakh, maxLakh } or null
function findBudget(text) {
    const range = text.match(/(\d+(?:\.\d+)?)\s*(lakh|crore)?\s*(?:to|-|and)\s*(\d+(?:\.\d+)?)\s*(lakh|crore)/);
    if (range) {
        const low = toLakh(range[1], range[2] || range[4]);
        const high = toLakh(range[3], range[4]);
        if (low !== null && high !== null) {
            return { minLakh: Math.min(low, high), maxLakh: Math.max(low, high) };
        }
    }
    let single = text.match(/(\d+(?:\.\d+)?)\s*(lakh|crore)\b/);
    let amount = null;
    if (single) {
        amount = toLakh(single[1], single[2]);
    } else {
        single = text.match(/\b(\d{6,9})\b/);           // 5000000 (rupees); a 10-digit phone number is ignored
        if (single) {
            amount = toLakh(single[1], "");
        }
    }
    if (amount === null) {
        return null;
    }
    const before = text.slice(0, text.indexOf(single[0]));
    if (/(above|over|more than|minimum|min|at least|atleast|starting|from)\s*$/.test(before.trim() + " ") ||
        /(above|over|more than|minimum|at least|atleast|starting)\s+$/.test(before)) {
        return { minLakh: amount, maxLakh: null };
    }
    return { minLakh: null, maxLakh: amount };          // "under 60 lakh", "budget 60 lakh", "60 lakh"
}

function findBedrooms(text) {
    let match = text.match(/\b([1-9])\s*(bhk|bed ?rooms?|bedroom)\b/);
    if (match) {
        return Number(match[1]);
    }
    match = text.match(/\b(one|single|two|three|four|five)\s*(bhk|bed ?rooms?|bedroom)\b/);
    if (match) {
        return NUMBER_WORDS[match[1]];
    }
    return null;
}

function findType(text) {
    if (has(text, /\b(plots?|land|lands)\b/)) return "plot";
    if (has(text, /\bpent ?house/)) return "penthouse";
    if (has(text, /\b(villas?|bungalows?)\b/)) return "villa";
    if (has(text, /\b(independent|individual)\s+(house|houses|home|homes)\b/)) return "independent-house";
    if (has(text, /\b(apartments?|flats?)\b/)) return "apartment";
    return "";
}

function findStatus(text) {
    if (has(text, /\bunder ?construction\b|\bnew launch|\bupcoming\b|\bongoing\b|\bpre ?launch/)) return "Under construction";
    if (has(text, /\bready to register\b/)) return "Ready to register";
    if (has(text, /\bready\s*(to\s*(move|occupy)|made|flats?|homes?|houses?|propert\w*|apartments?|villas?)\b|\bimmediate possession\b|\bmove in\b/)) return "Ready to move";
    return "";
}

// When they plan to buy. strict = true: only when the message is about buying or timing.
function findTimeline(text, strict) {
    if (strict && !has(text, /\b(buy|purchase|plan|planning|planned|move|shift|timeline|when)\b/)) {
        return "";
    }
    if (has(text, /\bimmediate possession\b/) && !has(text, /\bbuy\w* immediately\b/)) {
        return "";
    }
    if (has(text, /\b(immediately|immediate|urgent|urgently|asap|as soon as possible|this month|right away|right now)\b/)) return "Immediately";
    if (has(text, /\b(next month|within (a|one|1|2|3|two|three) months?|in (1|2|3|one|two|three|a few|few) months?|(1|2|3|one|two|three) months?)\b/)) return "Within 3 months";
    if (has(text, /\b(4|5|6|four|five|six) months?\b/)) return "Within 6 months";
    if (has(text, /\b(next year|this year|1 year|one year|a year|later|not urgent|just exploring|exploring)\b/)) return "6 months or later";
    return "";
}

function isYes(text) {
    return has(text, /^(yes|ok|sure|of course|definitely|yes please|please do|go ahead|why not)\b/);
}
function isNo(text) {
    return has(text, /^(no|not now|later|not yet|no thanks|not interested|maybe later)\b/);
}
function isAnything(text) {
    return has(text, /\b(any|anything|anywhere|no preference|not sure|doesnt matter|does not matter|either|flexible|all)\b/);
}

// Everything we can read from one message
function understand(text) {
    const found = {
        bedrooms: findBedrooms(text), type: findType(text), status: findStatus(text),
        area: "", otherPlace: "", chennai: has(text, /\b(chennai|madras)\b/),
        minLakh: null, maxLakh: null, amenity: null, home: null, siteVisit: ""
    };
    for (let i = 0; i < AREA_ALIASES.length; i++) {
        if (contains(text, AREA_ALIASES[i][0])) {
            found.area = AREA_ALIASES[i][1];
            break;
        }
    }
    if (found.area === "") {
        for (let i = 0; i < OTHER_PLACES.length; i++) {
            if (contains(text, OTHER_PLACES[i])) {
                found.otherPlace = OTHER_PLACES[i].replace(/\b[a-z]/g, function (letter) { return letter.toUpperCase(); });
                break;
            }
        }
    }
    const budget = findBudget(text);
    if (budget) {
        found.minLakh = budget.minLakh;
        found.maxLakh = budget.maxLakh;
    }
    for (let i = 0; i < AMENITIES.length; i++) {
        const amenity = AMENITIES[i];
        if (amenity.words.some(function (word) { return contains(text, word); })) {
            found.amenity = amenity;
            break;
        }
    }
    for (let i = 0; i < HOME_NAMES.length; i++) {
        if (contains(text, HOME_NAMES[i].name)) {
            found.home = properties.findBySlug(HOME_NAMES[i].slug);
            break;
        }
    }
    if (has(text, /\b(site visit|book a visit|schedule a visit|visit the (property|home|flat|house|site)|see the (property|home|flat|house))\b/)) {
        found.siteVisit = "Yes";
    }
    return found;
}

// True when the message names something to search on (BHK, budget, area...)
function hasFilters(found) {
    return found.bedrooms !== null || found.type !== "" || found.status !== "" || found.area !== "" ||
           found.minLakh !== null || found.maxLakh !== null;
}


/* ---------- 3. CUSTOMER ----------
   prefs = what this customer wants, remembered for THIS chat only.
   The browser keeps it and sends it back with each question. */
const PREF_FIELDS = ["area", "bedrooms", "type", "minLakh", "maxLakh", "status", "timeline", "siteVisit", "interest", "flexible"];
const TIMELINES = ["Immediately", "Within 3 months", "Within 6 months", "6 months or later"];

function numberOrNull(value) {
    const number = Number(value);
    if (value === null || value === undefined || value === "" || isNaN(number) || number < 0 || number > 100000) {
        return null;
    }
    return number;
}

// Only accept known values from the browser (never trust them blindly)
function cleanPrefs(raw) {
    const input = raw || {};
    const prefs = { area: "", bedrooms: null, type: "", minLakh: null, maxLakh: null, status: "", timeline: "", siteVisit: "", interest: "", flexible: [] };
    if (properties.AREAS.indexOf(input.area) !== -1) prefs.area = input.area;
    const bedrooms = numberOrNull(input.bedrooms);
    if (bedrooms !== null && bedrooms >= 1 && bedrooms <= 5) prefs.bedrooms = bedrooms;
    if (properties.TYPES.indexOf(input.type) !== -1) prefs.type = input.type;
    prefs.minLakh = numberOrNull(input.minLakh);
    prefs.maxLakh = numberOrNull(input.maxLakh);
    if (properties.STATUSES.indexOf(input.status) !== -1) prefs.status = input.status;
    if (TIMELINES.indexOf(input.timeline) !== -1) prefs.timeline = input.timeline;
    if (input.siteVisit === "Yes" || input.siteVisit === "Not now") prefs.siteVisit = input.siteVisit;
    if (typeof input.interest === "string") prefs.interest = input.interest.slice(0, 120);
    if (Array.isArray(input.flexible)) {
        prefs.flexible = input.flexible.filter(function (field) {
            return ["area", "bedrooms", "budget", "status"].indexOf(field) !== -1;
        });
    }
    return prefs;
}

// New details from the latest message replace the old ones
function updatePrefs(prefs, found) {
    if (found.area !== "") prefs.area = found.area;
    if (found.bedrooms !== null) prefs.bedrooms = found.bedrooms;
    if (found.type !== "") prefs.type = found.type;
    if (found.status !== "") prefs.status = found.status;
    if (found.minLakh !== null || found.maxLakh !== null) {
        prefs.minLakh = found.minLakh;
        prefs.maxLakh = found.maxLakh;
    }
    if (found.siteVisit !== "") prefs.siteVisit = found.siteVisit;
    if (found.home) prefs.interest = found.home.name;
    return prefs;
}

// 150 -> "₹1.5 Cr", 60 -> "₹60 L"
function money(lakh) {
    if (lakh >= 100) {
        return "₹" + String(Math.round(lakh) / 100) + " Cr";
    }
    return "₹" + String(lakh) + " L";
}

function budgetText(minLakh, maxLakh) {
    if (minLakh !== null && maxLakh !== null) return money(minLakh) + " – " + money(maxLakh);
    if (maxLakh !== null) return "under " + money(maxLakh);
    if (minLakh !== null) return "above " + money(minLakh);
    return "";
}

// "2 BHK apartment", "Villa", "3 BHK home"
function propertyTypeText(prefs) {
    let text = "";
    if (prefs.bedrooms !== null && prefs.type !== "plot") {
        text = prefs.bedrooms + " BHK ";
    }
    if (prefs.type !== "") {
        text += prefs.type.replace("-", " ");
    } else if (text !== "") {
        text += "home";
    }
    return text.trim();
}

// The customer's needs as words (saved in Supabase, shown to the team)
function detailsFor(prefs) {
    let location = "";
    if (prefs.area !== "") location = areaLabel(prefs.area);
    else if (prefs.flexible.indexOf("area") !== -1) location = "Any area";
    let budget = budgetText(prefs.minLakh, prefs.maxLakh);
    if (budget === "" && prefs.flexible.indexOf("budget") !== -1) budget = "Flexible";
    return {
        prefs: prefs,
        location: location,
        propertyType: propertyTypeText(prefs),
        budget: budget.charAt(0).toUpperCase() + budget.slice(1),
        status: prefs.status,
        timeline: prefs.timeline,
        siteVisit: prefs.siteVisit,
        interest: prefs.interest
    };
}

// The follow-up questions, asked one at a time and never twice
const FOLLOW_UPS = [
    { field: "area", text: "Which area do you prefer? We have homes in OMR, ECR, Adyar, Besant Nagar, Mylapore, Alwarpet, Kotturpuram, Nungambakkam and Kilpauk." },
    { field: "bedrooms", text: "How many bedrooms are you looking for: 1, 2, 3 or 4 BHK?" },
    { field: "budget", text: "What budget do you have in mind? (for example \"under 60 lakhs\" or \"1 to 2 crore\")" },
    { field: "status", text: "Do you prefer a ready-to-move home, or one under construction?" },
    { field: "timeline", text: "When are you planning to buy: immediately, within 3 months, or later?" },
    { field: "siteVisit", text: "Would you like our team to arrange a site visit?" }
];

function isKnown(prefs, field) {
    if (prefs.flexible.indexOf(field) !== -1) return true;
    if (field === "area") return prefs.area !== "";
    if (field === "bedrooms") return prefs.bedrooms !== null || prefs.type === "plot";
    if (field === "budget") return prefs.minLakh !== null || prefs.maxLakh !== null;
    if (field === "status") return prefs.status !== "";
    if (field === "timeline") return prefs.timeline !== "";
    return prefs.siteVisit !== "";
}

// The next useful question (one that is not answered and was not asked before)
function nextQuestion(prefs, history) {
    const askedBefore = history.filter(function (message) {
        return message.role === "assistant";
    }).map(function (message) {
        return message.content;
    }).join("\n");
    for (let i = 0; i < FOLLOW_UPS.length; i++) {
        const question = FOLLOW_UPS[i];
        if (!isKnown(prefs, question.field) && askedBefore.indexOf(question.text) === -1) {
            return question;
        }
    }
    return null;
}

// Which follow-up the assistant asked in its last message (or null)
function lastQuestionAsked(lastAssistantText) {
    for (let i = 0; i < FOLLOW_UPS.length; i++) {
        if (lastAssistantText.indexOf(FOLLOW_UPS[i].text) !== -1) {
            return FOLLOW_UPS[i];
        }
    }
    return null;
}


/* ---------- 4. FAQ SEARCH ---------- */

// "How can I get a home loan?" -> ["how", "home", "loan"] (concepts, no stop words)
function tokens(normalisedText) {
    const list = [];
    normalisedText.split(" ").forEach(function (word) {
        if (word === "" || STOP_WORDS.indexOf(word) !== -1 || /^\d/.test(word)) {
            return;
        }
        const token = CONCEPT_OF[word] || word;
        if (list.indexOf(token) === -1) {
            list.push(token);
        }
    });
    return list;
}

// The FAQ index: words of every question, and how rare each word is (filled by rebuild())
const FAQ_ENTRIES = [];
const WORD_COUNT = {};
// A rare word ("patta") counts more than a common one ("home")
function weight(token) {
    if (!WORD_COUNT[token]) {
        return 1;
    }
    return Math.log(1 + FAQ_ENTRIES.length / WORD_COUNT[token]);
}

// The known words used by the spelling fixer
function addToVocabulary(text) {
    text.split(/[^a-z]+/).forEach(function (word) {
        if (word.length >= 3) {
            VOCABULARY[word] = true;
        }
    });
}
// Extra words the spelling fixer should know (added in rebuild())
const EXTRA_WORDS = ("bhk budget lakh crore under below above between within villa villas plot plots penthouse independent " +
    "ready construction possession chennai madras available show want buy flat flats apartment apartments home homes house " +
    "houses property properties price prices near around immediately month months year visit site thanks hello bye goodbye " +
    "weather cricket movie news politics recipe song joke");

// The best FAQ entry for a question: { entry, score } (score 0 to 1), or null
function matchFaq(normalisedText) {
    const asked = tokens(normalisedText);
    if (asked.length === 0) {
        return null;
    }
    let best = null;
    FAQ_ENTRIES.forEach(function (item) {
        item.questions.forEach(function (questionTokens) {
            let shared = 0;
            let total = 0;
            const all = asked.slice();
            questionTokens.forEach(function (token) {
                if (all.indexOf(token) === -1) all.push(token);
            });
            all.forEach(function (token) {
                const w = weight(token);
                total += w;
                if (asked.indexOf(token) !== -1 && questionTokens.indexOf(token) !== -1) {
                    shared += w;
                }
            });
            const score = shared / total;
            if (!best || score > best.score) {
                best = { entry: item.entry, score: score };
            }
        });
    });
    return best;
}
const FAQ_GOOD_MATCH = 0.5;     // ★ change this value (0 to 1) to make FAQ matching stricter or looser

// Real facts for the {placeholders} in the FAQ answers
const site = knowledge.siteConfig;
let numbers = properties.overview();
const AREA_LIST = [];
const FACTS = {};   // filled by rebuild()
function fill(text) {
    return text.replace(/\{(\w+)\}/g, function (all, key) {
        if (FACTS[key] !== undefined) {
            return FACTS[key];
        }
        return all;
    });
}


/* ---------- 4b. REBUILD ----------
   The lists above are made from the homes, the FAQ and the site settings.
   content-store.service.js calls rebuild() after every change in the
   admin panel, so the assistant always answers from the latest data. */
function rebuild() {
    // Areas: the hand-written names + every street or locality in the homes
    AREA_ALIASES.splice(0, AREA_ALIASES.length);
    BASE_AREA_ALIASES.forEach(function (pair) { AREA_ALIASES.push(pair); });
    propertyListings.forEach(function (home) {
        const place = String(home.location || "").split(",")[0].toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
        if (place.length >= 5 && home.area && !AREA_ALIASES.some(function (pair) { return pair[0] === place; })) {
            AREA_ALIASES.push([place, home.area]);
        }
        // A new area added in the admin panel gets its label from the home's location
        if (home.area && !AREA_LABELS[home.area]) {
            AREA_LABELS[home.area] = String(home.location || home.area).split(",").pop().trim();
        }
    });
    AREA_ALIASES.sort(function (a, b) { return b[0].length - a[0].length; });   // longest names first

    // Home names, so "tell me about the banyan house" finds that home
    HOME_NAMES.splice(0, HOME_NAMES.length);
    propertyListings.forEach(function (home) {
        const name = String(home.name || "").toLowerCase().replace(/^the\s+/, "");
        if (name.length >= 6) {
            HOME_NAMES.push({ name: name, slug: home.slug });
        }
    });
    HOME_NAMES.sort(function (a, b) { return b.name.length - a.name.length; });

    // FAQ index
    FAQ_ENTRIES.splice(0, FAQ_ENTRIES.length);
    Object.keys(WORD_COUNT).forEach(function (key) { delete WORD_COUNT[key]; });
    faq.forEach(function (entry) {
        FAQ_ENTRIES.push({
            entry: entry,
            questions: (entry.questions || []).map(function (question) {
                return tokens(normalise(question, false));
            })
        });
    });
    FAQ_ENTRIES.forEach(function (item) {
        const seen = {};
        item.questions.forEach(function (list) {
            list.forEach(function (token) { seen[token] = true; });
        });
        Object.keys(seen).forEach(function (token) {
            WORD_COUNT[token] = (WORD_COUNT[token] || 0) + 1;
        });
    });

    // Known words for the spelling fixer
    Object.keys(VOCABULARY).forEach(function (key) { delete VOCABULARY[key]; });
    faq.forEach(function (entry) {
        (entry.questions || []).forEach(function (question) { addToVocabulary(normalise(question, false)); });
    });
    Object.keys(CONCEPT_OF).forEach(addToVocabulary);
    Object.keys(WORD_MAP).forEach(function (word) { addToVocabulary(WORD_MAP[word]); });
    AREA_ALIASES.forEach(function (pair) { addToVocabulary(pair[0]); });
    OTHER_PLACES.forEach(addToVocabulary);
    AMENITIES.forEach(function (amenity) { amenity.words.forEach(addToVocabulary); });
    HOME_NAMES.forEach(function (item) { addToVocabulary(item.name); });
    addToVocabulary(EXTRA_WORDS);

    // Real facts for the {placeholders} in the FAQ answers
    numbers = properties.overview();
    AREA_LIST.splice(0, AREA_LIST.length);
    properties.AREAS.forEach(function (code) { AREA_LIST.push(areaLabel(code)); });
    Object.keys(FACTS).forEach(function (key) { delete FACTS[key]; });
    FACTS.brand = site.brand;
    FACTS.email = site.email;
    FACTS.address = (site.addressLines || []).join(", ");
    FACTS.hours = site.hours;
    FACTS.closed = site.hoursClosed;
    FACTS.phoneLine = "";
    if (AREA_LIST.length > 1) {
        FACTS.areaList = AREA_LIST.slice(0, -1).join(", ") + " and " + AREA_LIST[AREA_LIST.length - 1];
    } else {
        FACTS.areaList = AREA_LIST.join("");
    }
    FACTS.total = String(numbers.total);
    FACTS.cheapest = numbers.cheapest ? numbers.cheapest.price : "";
    FACTS.dearest = numbers.dearest ? numbers.dearest.price : "";
    if (site.phone && site.phone.indexOf("0000 0000") === -1) {
        FACTS.phoneLine = ", call " + site.phone;     // only once a real phone number is set
    }
}
rebuild();


/* ---------- 5. ANSWERS ---------- */

const COUNT_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
function countWord(number) {
    return COUNT_WORDS[number] || String(number);
}

// An answer: reply text, home slugs for cards, chips, and the enquiry form if needed
function reply(text, extra) {
    const answer = { text: text, slugs: [], suggestions: [], form: "", formProperty: "" };
    return Object.assign(answer, extra || {});
}

// Search filters from prefs ("any" choices are left out)
function filtersFrom(prefs) {
    const filters = {};
    if (prefs.area !== "") filters.area = prefs.area;
    if (prefs.type !== "") filters.type = prefs.type;
    if (prefs.bedrooms !== null && prefs.type !== "plot") filters.bedrooms = prefs.bedrooms;
    if (prefs.status !== "") filters.status = prefs.status;
    if (prefs.minLakh !== null) filters.min_price_lakh = prefs.minLakh;
    if (prefs.maxLakh !== null) filters.max_price_lakh = prefs.maxLakh;
    return filters;
}

// "2 BHK apartments in OMR under ₹60 L (ready to move)"
function describe(filters) {
    let text = TYPE_PLURALS[filters.type] || "homes";
    if (filters.bedrooms) {
        text = filters.bedrooms + " BHK " + text;
    }
    if (filters.status === "Under construction") {
        text = "under-construction " + text;
    } else if (filters.status) {
        text = filters.status.toLowerCase() + " " + text;
    }
    if (filters.area) {
        text += " in " + areaLabel(filters.area);
    }
    let minLakh = null;
    let maxLakh = null;
    if (filters.min_price_lakh !== undefined) minLakh = filters.min_price_lakh;
    if (filters.max_price_lakh !== undefined) maxLakh = filters.max_price_lakh;
    const budget = budgetText(minLakh, maxLakh);
    if (budget !== "") {
        text += " " + budget;
    }
    return text;
}

// Lowest and highest price among the matching homes
function priceRange(filters) {
    const low = properties.search(Object.assign({}, filters, { sort: "price_low_to_high", limit: 1 })).homes[0];
    const high = properties.search(Object.assign({}, filters, { sort: "price_high_to_low", limit: 1 })).homes[0];
    if (!low || !high || low.price === high.price) {
        return "";
    }
    return ", priced from " + low.price + " to " + high.price;
}

function runSearch(filters) {
    let sort = "featured";
    if (filters.max_price_lakh !== undefined || filters.min_price_lakh !== undefined) {
        sort = "price_low_to_high";
    }
    return properties.search(Object.assign({}, filters, { sort: sort, limit: 4 }));
}

// Search the homes and describe the result. If nothing matches, relax one filter at a
// time (status, budget, BHK, area, type) and say clearly what was changed.
function searchAnswer(filters, intro) {
    const result = runSearch(filters);
    // "Yes! We have..." or "Based on what you've told me, we have..."
    let weHave = "We have ";
    if (intro.slice(-2) === ", ") {
        weHave = "we have ";
    }
    if (result.total > 0) {
        let text = intro + weHave + countWord(result.total) + " " + describe(filters) + priceRange(filters) + ".";
        if (result.total === 1) {
            text = intro + weHave + "one home that matches: " + describe(filters) + ".";
        } else if (result.total > result.homes.length) {
            text += " Here are the top " + countWord(result.homes.length) + ":";
        } else {
            text += " Here they are:";
        }
        return reply(text, { slugs: result.homes.map(function (home) { return home.slug; }), total: result.total });
    }

    const order = ["status", "budget", "bedrooms", "area", "type"];
    const relaxed = Object.assign({}, filters);
    for (let i = 0; i < order.length; i++) {
        const key = order[i];
        if (key === "budget") {
            if (relaxed.max_price_lakh === undefined && relaxed.min_price_lakh === undefined) continue;
            delete relaxed.max_price_lakh;
            delete relaxed.min_price_lakh;
        } else {
            if (relaxed[key] === undefined) continue;
            delete relaxed[key];
        }
        let sort = "featured";
        if (key === "budget") {
            sort = "price_low_to_high";   // the cheapest homes above the budget first
        }
        const wider = properties.search(Object.assign({}, relaxed, { sort: sort, limit: 3 }));
        if (wider.total > 0) {
            let change = "";
            if (key === "budget") change = "The closest options in a slightly higher budget start at " + wider.homes[0].price + ":";
            else if (key === "area") change = "We do have " + describe(relaxed) + " in other areas:";
            else change = "Here are some similar options (" + describe(relaxed) + "):";
            return reply("I'm sorry, we don't have any " + describe(filters) + " right now. " + change, {
                slugs: wider.homes.map(function (home) { return home.slug; }), total: 0
            });
        }
    }
    return reply("I'm sorry, we don't have any " + describe(filters) + " right now. Our consultant can tell you about upcoming options.", { total: 0, form: "enquiry" });
}

// "What properties are available?" -> a short overview with featured homes
function overviewAnswer(prefs, name) {
    const filters = filtersFrom(prefs);
    if (Object.keys(filters).length > 0) {
        return searchAnswer(filters, "Based on what you've told me, ");
    }
    const beds = numbers.bedroomCounts;
    const featured = properties.search({ limit: 3 });
    let hello = "";
    if (name) {
        hello = ", " + name;
    }
    const text = "Great question" + hello + "! We have " + numbers.total + " homes across Chennai: " +
        (beds["1 BHK"] || 0) + " × 1 BHK, " + (beds["2 BHK"] || 0) + " × 2 BHK, " + (beds["3 BHK"] || 0) + " × 3 BHK, " +
        (beds["4 BHK"] || 0) + " × 4 BHK, " + (beds["5+ BHK"] || 0) + " × 5+ BHK and " + (beds.plots || 0) + " plots, " +
        "priced from " + numbers.cheapest.price + " to " + numbers.dearest.price + ". Here are a few featured homes:";
    return reply(text, { slugs: featured.homes.map(function (home) { return home.slug; }) });
}

function locationsAnswer(otherPlace) {
    const counts = properties.AREAS.map(function (area) {
        return areaLabel(area) + " (" + numbers.areas[area].count + ")";
    }).join(", ");
    let text = "All our homes are in Chennai: " + counts + ".";
    if (otherPlace) {
        text = "I'm sorry, we don't have homes in " + otherPlace + " right now. " + text;
    }
    return reply(text);
}

// The cheapest home for each BHK, from the real data
function pricesAnswer() {
    const lines = [];
    [1, 2, 3, 4, 5].forEach(function (rooms) {
        const cheapest = properties.search({ bedrooms: rooms, sort: "price_low_to_high", limit: 1 });
        if (cheapest.total > 0) {
            let label = rooms + " BHK";
            if (rooms === 5) label = "5+ BHK";
            lines.push("- " + label + ": from " + cheapest.homes[0].price + " (" + cheapest.total + " homes)");
        }
    });
    const plot = properties.search({ type: "plot", sort: "price_low_to_high", limit: 1 });
    if (plot.total > 0) {
        lines.push("- Plots: from " + plot.homes[0].price + " (" + plot.total + " plots)");
    }
    return reply("Our homes range from " + numbers.cheapest.price + " (" + numbers.cheapest.name + ") to " +
        numbers.dearest.price + " (" + numbers.dearest.name + "). Starting prices:\n" + lines.join("\n"));
}

// The features listed most often across all homes
function amenitiesAnswer() {
    const counts = {};
    propertyListings.forEach(function (home) {
        home.highlights.forEach(function (item) {
            if (/bhk|possession|ready to|residential plot|villa$|apartment$/i.test(item)) {
                return;   // not an amenity
            }
            counts[item] = (counts[item] || 0) + 1;
        });
    });
    const top = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 8);
    return reply("Amenities differ from home to home. The features our homes list most often are:\n- " +
        top.join("\n- ") + "\nEach home's card and details page lists its own highlights. Is there a feature you need, like parking or a pool?");
}

// "Is parking available?" -> the homes that list it (from their highlights)
function amenityAnswer(amenity, prefs) {
    const filters = filtersFrom(prefs);
    let result = properties.search(Object.assign({}, filters, { keyword: amenity.search, limit: 3 }));
    let where = "";
    if (Object.keys(filters).length > 0) {
        where = " among " + describe(filters);
        if (result.total === 0) {
            result = properties.search({ keyword: amenity.search, limit: 3 });
            where = "";
        }
    }
    if (result.total === 0) {
        return reply("None of our listings mention " + amenity.label + " right now. Each home's highlights show its features, and our consultant can confirm the details for any home you like.");
    }
    let text = "Yes! " + countWord(result.total).charAt(0).toUpperCase() + countWord(result.total).slice(1) +
        " of our homes" + where + " list " + amenity.label + " in their highlights. For example:";
    if (amenity.search === "parking") {
        text += "\n(Parking for other homes isn't listed on the website, so our consultant can confirm it for any home you like.)";
    }
    return reply(text, { slugs: result.homes.map(function (home) { return home.slug; }) });
}

function offersAnswer() {
    const offer = knowledge.getActiveOffer();
    if (!offer) {
        return reply("There are no offers or discounts on our website right now. Our consultant will let you know if a new offer comes up.");
    }
    const home = properties.findBySlug(offer.propertySlug);
    let text = "Our current flash offer: ";
    if (home) {
        text += home.name + " (" + home.location + "), normally " + home.price + ", now " + offer.offerPrice + " (save " + offer.saving + ").";
    } else {
        text += "now " + offer.offerPrice + " (save " + offer.saving + ").";
    }
    text += " The offer ends on " + offer.endsOn + ".";
    let slugs = [];
    let homeName = "";
    if (home) {
        slugs = [home.slug];
        homeName = home.name;
    }
    return reply(text, { slugs: slugs, form: "enquiry", formProperty: homeName });
}

function homeDetailsAnswer(home) {
    let rooms = home.bedrooms + " BHK";
    if (home.type === "plot") rooms = "plot";
    let status = home.status;
    if (home.possession) status += " (" + home.possession + ")";
    const text = home.name + " is a " + home.typeLabel.toLowerCase() + " in " + home.location + ": " + rooms + ", " +
        home.size + ", " + home.price + ", " + status.toLowerCase() + ". " + home.description +
        "\nHighlights: " + home.highlights.join(", ") + ".";
    return reply(text, { slugs: [home.slug], formProperty: home.name });
}

// FAQ entries that build their answer from the live data
function actionAnswer(action, prefs, name) {
    if (action === "overview") return overviewAnswer(prefs, name);
    if (action === "locations") return locationsAnswer("");
    if (action === "prices") return pricesAnswer();
    if (action === "amenities") return amenitiesAnswer();
    if (action === "offers") return offersAnswer();
    if (action === "parking") return amenityAnswer(AMENITIES[0], prefs);
    if (action === "status_ready") {
        return searchAnswer(Object.assign(filtersFrom(prefs), { status: "Ready to move" }), "Yes! ");
    }
    if (action === "status_construction") {
        return searchAnswer(Object.assign(filtersFrom(prefs), { status: "Under construction" }), "Yes! ");
    }
    return null;
}

function faqAnswer(entry, prefs, name) {
    let answer = null;
    if (entry.action) {
        answer = actionAnswer(entry.action, prefs, name);
    }
    if (!answer) {
        answer = reply(fill(entry.answer));
    }
    if (entry.form) {
        answer.form = entry.form;
        if (!answer.formProperty) answer.formProperty = prefs.interest;
    }
    answer.faqId = entry.id;
    return answer;
}

// Chips under the answer: the next useful things to ask
function suggestionsFor(prefs, answer) {
    const list = [];
    if (prefs.area === "") list.push("Show homes in OMR");
    if (prefs.maxLakh === null && prefs.minLakh === null) list.push("Homes under ₹60 L");
    if (prefs.bedrooms === null && prefs.type === "") list.push("Do you have 3 BHK apartments?");
    if (answer.slugs.length > 0 && prefs.siteVisit === "") list.push("Can I book a site visit?");
    if (prefs.status === "") list.push("Ready to move homes");
    list.push("How can I get a home loan?");
    list.push("Can I speak to a consultant?");
    return list.slice(0, 3);
}


/* ---------- 6. MAIN ---------- */

const GREETING = /^(hi|hello|hey|good (morning|afternoon|evening|day)|gm|hi there|hello there)( (there|team|abi|assistant|sir|madam|anna|bro|dear|ji|all))*$/;
const THANKS = /\b(thanks|thank you|thanks a lot|many thanks)\b/;
const BYE = /\b(bye|goodbye|good bye|see you|talk later|good night)\b/;
const DOMAIN = /\b(home|homes|house|houses|flat|flats|apartment|apartments|property|properties|villa|villas|plot|plots|bhk|price|prices|cost|budget|lakh|crore|loan|emi|bank|document|documents|registration|register|stamp|patta|rera|visit|booking|book|buy|sell|rent|area|location|amenities|parking|construction|possession|sqft|builder|estate|estates|real estate|consultant|agent|company|office|contact|investment)\b/;

// The previous messages, cleaned: [{ role, content }]
function cleanHistory(rawMessages) {
    const list = [];
    (rawMessages || []).slice(-20).forEach(function (message) {
        if (message && (message.role === "user" || message.role === "assistant")) {
            let slugs = [];
            if (Array.isArray(message.slugs)) {
                slugs = message.slugs.slice(0, 6).map(String);
            }
            list.push({ role: message.role, content: String(message.content || "").slice(0, 2000), slugs: slugs });
        }
    });
    return list;
}

function cleanName(raw) {
    const name = String(raw || "").replace(/\s+/g, " ").trim();
    if (name.length < 2 || name.length > 60 || !/^[\p{L}\p{M} .'-]+$/u.test(name)) {
        return "";
    }
    return name.split(" ")[0];   // first name sounds friendlier
}

// A short answer to the question the assistant just asked ("OMR", "2", "yes")
function answerToFollowUp(asked, text, prefs, found) {
    const words = text.split(" ").length;
    if (!asked || words > 8) {
        return false;
    }
    if (asked.field === "area") {
        if (found.area !== "") return true;
        if (isAnything(text)) { prefs.flexible.push("area"); return true; }
    }
    if (asked.field === "bedrooms") {
        const plain = text.match(/^([1-5])$/);
        if (plain) { prefs.bedrooms = Number(plain[1]); return true; }
        if (found.bedrooms !== null || found.type !== "") return true;
        if (isAnything(text)) { prefs.flexible.push("bedrooms"); return true; }
    }
    if (asked.field === "budget") {
        const plain = text.match(/^(?:around |about |under |below |upto |up to )?(\d+(?:\.\d+)?)$/);
        if (plain) {
            const amount = parseFloat(plain[1]);
            prefs.minLakh = null;
            if (amount >= 10) {
                prefs.maxLakh = amount;          // "60" = 60 lakh
            } else {
                prefs.maxLakh = amount * 100;    // "2" = 2 crore
            }
            return true;
        }
        if (found.minLakh !== null || found.maxLakh !== null) return true;
        if (isAnything(text) || has(text, /\bno budget\b/)) { prefs.flexible.push("budget"); return true; }
    }
    if (asked.field === "status") {
        if (found.status !== "") return true;
        if (has(text, /^ready\b/)) { prefs.status = "Ready to move"; return true; }
        if (has(text, /construction/)) { prefs.status = "Under construction"; return true; }
        if (isAnything(text)) { prefs.flexible.push("status"); return true; }
    }
    if (asked.field === "timeline") {
        const timeline = findTimeline(text, false);
        if (timeline !== "") { prefs.timeline = timeline; return true; }
    }
    if (asked.field === "siteVisit") {
        if (isYes(text)) { prefs.siteVisit = "Yes"; return true; }
        if (isNo(text)) { prefs.siteVisit = "Not now"; return true; }
    }
    return false;
}

/* ---------- 4c. THE PROPERTY IN FOCUS + FOLLOW-UP QUESTIONS ----------
   "What is its price?", "Is parking available there?", "Tell me about the
   second one": the customer means a home from earlier in the chat.
   - The chat window sends, with every earlier answer, the homes it showed
     (slugs). The home in focus is: the one named now, "the first/second/
     last one" of the homes just shown, the only home just shown, or the
     home the customer named before.
   - Every answer comes from that home's real data: price, location,
     highlights (amenities), specifications from the admin panel, nearby
     landmark names. Anything not listed is never guessed: the customer is
     told our consultant will confirm it, and the question is saved as
     "unanswered" for the admin panel. */
const FIELDS = [
    { key: "visit", pattern: /\b(visit|site visit|see it|see the (home|property|flat|villa|place)|viewing|come and see|tomorrow|this weekend)\b/ },
    { key: "price", pattern: /\b(price|prices|cost|costs|rate|how much|amount|value|budget of)\b/ },
    { key: "parking", pattern: /\b(parking|car park|car parking|park my car|garage)\b/ },
    { key: "floor", pattern: /\b(floor|floors|storey|storeys|which level)\b/ },
    { key: "location", pattern: /\b(where|location|located|address|locality|landmark|landmarks|nearby|near by|surroundings|neighbourhood|neighborhood)\b/ },
    { key: "amenities", pattern: /\b(amenities|amenity|facilities|facility|features|highlights)\b/ },
    { key: "status", pattern: /\b(ready|possession|handover|under construction|completed|completion|move in)\b/ },
    { key: "size", pattern: /\b(size|sq ft|sqft|square feet|square foot|built up|builtup|carpet|plot area|how big)\b/ },
    { key: "rooms", pattern: /\b(bedroom|bedrooms|bathroom|bathrooms|toilet|toilets|rooms)\b/ },
    { key: "details", pattern: /\b(tell me (more )?about|more details|details|more info|information|describe|about this|about that|about it)\b/ }
];
const REFERENCE = /\b(it|its|this|that|these|those|the property|the home|the house|the flat|the villa|the project|same|there|this one|that one)\b/;
const OTHER_HOMES = /\b(other|another|more|else|different)\b/;

function fieldIn(text) {
    const field = FIELDS.find(function (item) { return item.pattern.test(text); });
    return field ? field.key : "";
}

// "the second one" -> 1, "the last one" -> -1, nothing -> null
function ordinalIn(text) {
    const words = [["first", 0], ["1st", 0], ["second", 1], ["2nd", 1], ["third", 2], ["3rd", 2], ["fourth", 3], ["4th", 3], ["last", -1]];
    for (const pair of words) {
        if (new RegExp("\\b" + pair[0] + "( one| home| property| flat| villa| option)?\\b").test(text)) {
            return pair[1];
        }
    }
    return null;
}

// The homes in the most recent answer that showed homes
function lastShownHomes(history) {
    for (let i = history.length - 1; i >= 0; i--) {
        const message = history[i];
        if (message.role === "assistant" && message.slugs && message.slugs.length > 0) {
            return message.slugs.map(properties.findBySlug).filter(function (home) { return home !== null; });
        }
    }
    return [];
}

// Every home shown in this chat (so "other properties" can skip them)
function allShownSlugs(history) {
    const slugs = [];
    history.forEach(function (message) {
        (message.slugs || []).forEach(function (slug) {
            if (slugs.indexOf(slug) === -1) slugs.push(slug);
        });
    });
    return slugs;
}

function findHomeByName(name) {
    if (!name) return null;
    return propertyListings.find(function (home) { return home.name === name; }) || null;
}

// { single: the home in focus or null, list: the homes just shown }
function homeInFocus(text, history, prefs) {
    const shown = lastShownHomes(history);
    const ordinal = ordinalIn(text);
    if (ordinal !== null && shown.length > 0) {
        const index = ordinal === -1 ? shown.length - 1 : Math.min(ordinal, shown.length - 1);
        return { single: shown[index], list: shown };
    }
    if (shown.length === 1) {
        return { single: shown[0], list: shown };
    }
    const named = findHomeByName(prefs.interest);
    if (named && (shown.length === 0 || REFERENCE.test(text))) {
        return { single: named, list: shown };
    }
    return { single: null, list: shown };
}

// Highlights + specifications that match a word ("park" -> ["Covered car parking"])
function featuresMatching(home, pattern) {
    const found = [];
    (home.highlights || []).forEach(function (item) {
        if (pattern.test(item.toLowerCase())) found.push(item);
    });
    (home.specifications || []).forEach(function (spec) {
        if (pattern.test((spec.label + " " + spec.value).toLowerCase())) found.push(spec.label + ": " + spec.value);
    });
    return found;
}

function statusText(home) {
    let text = home.status.toLowerCase();
    if (home.status === "Ready to move") text = "ready to move in";
    if (home.possession) text += " (possession " + home.possession + ")";
    return text;
}

function followUpChips(field) {
    const chips = [["location", "Where is it located?"], ["price", "What is the price?"], ["parking", "Is car parking available?"],
        ["status", "Is it ready to move?"], ["amenities", "What amenities are there?"], ["visit", "Can I book a site visit?"]];
    return chips.filter(function (chip) { return chip[0] !== field; }).slice(0, 4).map(function (chip) { return chip[1]; });
}

// One field of one home, from its real data
function fieldAnswer(home, field, text, showCard) {
    const extra = { formProperty: home.name, noFollowUp: true, suggestions: followUpChips(field), focusSlug: home.slug };
    if (showCard) extra.slugs = [home.slug];
    const notListed = function (what) {
        return reply("I don't have " + what + " for " + home.name + " on our website yet, and I don't want to guess. Our property consultant will confirm it for you - just fill in the short form below.",
            Object.assign(extra, { form: "enquiry", unanswered: "missing_detail" }));
    };

    if (field === "price") {
        let answerText = home.name + " (" + home.location + ") is priced at " + home.price + ".";
        const offer = knowledge.getActiveOffer();
        if (offer && offer.propertySlug === home.slug) {
            answerText += " Flash offer: now " + offer.offerPrice + " (save " + offer.saving + ") until " + offer.endsOn + ".";
        }
        if (home.status === "Sold out") answerText += " Please note it is sold out.";
        answerText += " Payment plans and other charges are shared by our consultant.";
        return reply(answerText, extra);
    }
    if (field === "location") {
        let answerText = home.name + " is in " + home.location + ", Chennai.";
        const nearby = properties.nearbyFor(home);
        const lines = [];
        ["Rail", "Hospitals", "Schools", "Parks", "IT parks", "Shopping"].forEach(function (type) {
            if (nearby[type] && lines.length < 4) lines.push("- " + type + ": " + nearby[type].slice(0, 2).join(", "));
        });
        if (lines.length > 0) {
            answerText += " Well-known places in this area:\n" + lines.join("\n") + "\n(These are landmarks in the neighbourhood, not distances from the home - the property page shows real distances on Google Maps.)";
        }
        return reply(answerText, extra);
    }
    if (field === "parking") {
        const parking = featuresMatching(home, /park/);
        if (parking.length === 0) return notListed("the car parking details");
        return reply("Yes - " + home.name + " lists: " + parking.join(", ") + ".", extra);
    }
    if (field === "floor") {
        const floor = featuresMatching(home, /floor|storey|level/);
        if (floor.length === 0) return notListed("the floor details");
        return reply(home.name + ": " + floor.join(", ") + ".", extra);
    }
    if (field === "amenities") {
        const list = (home.highlights || []).concat((home.specifications || []).map(function (spec) { return spec.label + ": " + spec.value; }));
        if (list.length === 0) return notListed("the amenities");
        return reply(home.name + " offers:\n- " + list.join("\n- ") + "\nAnything not listed here can be confirmed by our consultant.", extra);
    }
    if (field === "status") {
        return reply(home.name + " is " + statusText(home) + ".", extra);
    }
    if (field === "size") {
        if (home.type === "plot") return reply(home.name + " is a residential plot of " + home.size + ".", extra);
        return reply(home.name + " has " + home.size + " of built-up area, with " + home.bedrooms + " bedrooms and " + home.bathrooms + " bathrooms.", extra);
    }
    if (field === "rooms") {
        if (home.type === "plot") return reply(home.name + " is a plot of land, so it has no bedrooms yet.", extra);
        return reply(home.name + " is a " + home.bedrooms + " BHK: " + home.bedrooms + " bedrooms and " + home.bathrooms + " bathrooms, " + home.size + ".", extra);
    }
    if (field === "visit") {
        let when = "your preferred date";
        if (/\btomorrow\b/.test(text)) when = "tomorrow's date";
        return reply("Of course! You can visit " + home.name + " in " + home.location + ". Please fill in the short form below with " + when +
            ", and our team will call you to confirm a time.", Object.assign(extra, { form: "site_visit", siteVisit: true }));
    }
    // details
    const answer = homeDetailsAnswer(home);
    answer.focusSlug = home.slug;
    answer.noFollowUp = true;
    answer.suggestions = followUpChips("details");
    return answer;
}

// One field for each of the homes just shown ("What are their prices?")
function listFieldAnswer(homes, field) {
    const lines = homes.map(function (home) {
        if (field === "price") return "- " + home.name + ": " + home.price;
        if (field === "location") return "- " + home.name + ": " + home.location;
        if (field === "status") return "- " + home.name + ": " + statusText(home);
        if (field === "size") return "- " + home.name + ": " + home.size;
        if (field === "rooms") return "- " + home.name + ": " + (home.type === "plot" ? "plot" : home.bedrooms + " BHK, " + home.bathrooms + " bathrooms");
        const pattern = field === "parking" ? /park/ : field === "floor" ? /floor|storey|level/ : /./;
        const found = featuresMatching(home, pattern);
        return "- " + home.name + ": " + (found.length ? found.slice(0, 4).join(", ") : "not listed (our consultant will confirm)");
    });
    return reply("For the homes I just showed:\n" + lines.join("\n") + "\nAsk me about any one of them for more details.",
        { noFollowUp: true, suggestions: ["Tell me about the first one", "Can I book a site visit?"] });
}

// "What other properties are available?" - homes not shown yet
function otherHomesAnswer(prefs, history) {
    const shown = allShownSlugs(history);
    const filters = filtersFrom(prefs);
    const result = properties.search(Object.assign({}, filters, { limit: 1000, noLimit: true }));
    const fresh = result.homes.filter(function (home) { return shown.indexOf(home.slug) === -1; });
    if (fresh.length === 0) {
        return reply("Those are all the homes that match what you're looking for right now. Would you like me to widen the search, for example another area or budget?",
            { suggestions: ["Show all homes", "Homes in OMR", "Homes under ₹1 Cr"] });
    }
    let what = "homes";
    if (Object.keys(filters).length > 0) what = describe(filters);
    return reply("Here are other " + what + " you haven't seen yet (" + fresh.length + " more in total):", { slugs: fresh.slice(0, 3).map(function (home) { return home.slug; }), total: fresh.length });
}

// Rebuilds what the customer wants from the earlier messages of this chat
function prefsFromHistory(history) {
    const prefs = cleanPrefs({});
    let lastAssistant = "";
    history.forEach(function (message) {
        if (message.role === "assistant") {
            lastAssistant = message.content;
            return;
        }
        // Skip the answers to "your full name?" / "your mobile number?" (never read as a budget)
        const aboutHomes = DOMAIN.test(normalise(message.content, true));
        if ((/full name|mobile number|phone number/i.test(lastAssistant) && !aboutHomes) || /^\+?[\d\s-]{8,}$/.test(message.content.trim())) {
            return;
        }
        const text = normalise(message.content, true);
        const found = understand(text);
        if (REFERENCE.test(text) && fieldIn(text) === "status") {
            found.status = "";
        }
        answerToFollowUp(lastQuestionAsked(lastAssistant), text, prefs, found);
        updatePrefs(prefs, found);
        const timeline = findTimeline(text, true);
        if (timeline !== "") prefs.timeline = timeline;
    });
    return prefs;
}


// Picks the right answer for the customer's latest message
function chooseAnswer(question, history, prefs, name) {
    const text = normalise(question, true);
    const found = understand(text);
    // "Is it / this property ready to move?" asks about a home: it must not become a search filter
    if (REFERENCE.test(text) && fieldIn(text) === "status") {
        found.status = "";
    }
    const lastAssistant = history.filter(function (m) { return m.role === "assistant"; }).map(function (m) { return m.content; }).pop() || "";
    const hello = name ? ", " + name : "";

    // 1. Identity: "I am not Ashok", "my name is Ravi" (the chat window also handles this)
    if (has(text, /\b(i am|im|i m|this is)\s+not\s+(?!interested|sure|looking|ready|able|happy|okay|ok|from|buying|a |an )[a-z]+/) || has(text, /\b(wrong name|not my name)\b/)) {
        return reply("I'm so sorry about the mix-up! May I know your correct name, please?");
    }
    // 2. Greetings, thanks and goodbyes (only when that is the whole message)
    if (GREETING.test(text)) {
        return reply("Hello" + hello + "! I'm the ABI Property Assistant. Are you looking for an apartment, a villa or a plot? Tell me your preferred area or budget and I'll show you matching homes.",
            { suggestions: ["What properties are available?", "Homes under ₹60 L", "Show homes in OMR"] });
    }
    const otherWords = text.replace(/\b(ok|yes|so|very|much|a lot|lot|thanks|thank you|bye|goodbye|good bye|see you|talk later|good night|great|super|nice|for|the|help|your|all|and|you|really)\b/g, "").trim();
    if ((THANKS.test(text) || BYE.test(text)) && otherWords === "") {
        if (BYE.test(text)) {
            return reply("Thank you for chatting with ABI Estates" + hello + "! Our team will be happy to help whenever you're ready. Have a great day!");
        }
        return reply("You're welcome" + hello + "! Is there anything else I can help you with?",
            { suggestions: ["Can I book a site visit?", "What properties are available?", "Can I speak to a consultant?"] });
    }

    // 3. A short answer to the question asked just before ("OMR", "2", "yes")
    const asked = lastQuestionAsked(lastAssistant);
    const isAnswer = answerToFollowUp(asked, text, prefs, found);
    updatePrefs(prefs, found);
    const timeline = findTimeline(text, true);     // "I want to buy immediately"
    if (timeline !== "") {
        prefs.timeline = timeline;
    }
    if (isAnswer) {
        if (asked.field === "siteVisit") {
            if (prefs.siteVisit === "Yes") {
                return reply("Wonderful! Please fill in the short form below with your preferred date, and our team will call you to confirm a time.",
                    { form: "site_visit", formProperty: prefs.interest, noFollowUp: true });
            }
            return reply("No problem! You can ask for a site visit any time. Is there anything else you'd like to know?");
        }
        if (asked.field === "timeline") {
            return reply("Thank you, that helps our team plan for you.");
        }
        return searchAnswer(filtersFrom(prefs), "Thanks! Based on what you've told me, ");
    }

    // 4. A question about one named home ("What is the price of The Banyan House?")
    const field = fieldIn(text);
    const focus = homeInFocus(text, history, prefs);
    if (found.home) {
        const alreadyShown = focus.list.length === 1 && focus.list[0].slug === found.home.slug;
        return fieldAnswer(found.home, field || "details", text, !alreadyShown);
    }

    // 4b. A follow-up about the home in focus ("What is its price?", "Tell me about the second one")
    // ("Is it ready to move?" also looks like a status search, so a status-only question about a home in focus counts too)
    const onlyStatus = found.status !== "" && found.bedrooms === null && found.type === "" && found.area === "" &&
        found.minLakh === null && found.maxLakh === null;
    const statusFollowUp = onlyStatus && field === "status" && focus.single && (REFERENCE.test(text) || focus.list.length === 1);
    if (field && (!hasFilters(found) || statusFollowUp) && !found.otherPlace) {
        if (focus.single) {
            const alreadyShown = focus.list.length === 1 && focus.list[0].slug === focus.single.slug;
            prefs.interest = focus.single.name;
            if (field === "visit") prefs.siteVisit = "Yes";
            return fieldAnswer(focus.single, field, text, !alreadyShown);
        }
        if (focus.list.length > 1 && field !== "visit" && field !== "details") {
            return listFieldAnswer(focus.list, field);
        }
        if (field === "location" && !REFERENCE.test(text)) {
            return locationsAnswer("");
        }
        if (REFERENCE.test(text) && field !== "visit") {
            const answer = overviewAnswer(prefs, name);
            answer.text = "Which home would you like to know about? Here are a few of our homes - tap one, or tell me its name.";
            return answer;
        }
    }

    const best = matchFaq(text);
    const goodFaq = best && best.score >= FAQ_GOOD_MATCH;
    const processTopics = ["loan", "document", "registration", "booking", "visit", "contact", "company", "construction", "service", "assistant", "smalltalk"];

    // 5. A place where we have no homes
    if (found.otherPlace) {
        const answer = locationsAnswer(found.otherPlace);
        answer.text += " Would you like to see homes in one of these areas?";
        return answer;
    }
    // 6. A buying question (loan, documents, visit, contact...) answered from the FAQ
    if (goodFaq && processTopics.indexOf(best.entry.topic) !== -1 && !hasFilters(found)) {
        return faqAnswer(best.entry, prefs, name);
    }
    // 7. An amenity ("Is parking available?")
    if (found.amenity) {
        return amenityAnswer(found.amenity, prefs);
    }
    // 7b. "What other properties are available?" (skips the homes already shown)
    if (OTHER_HOMES.test(text) && has(text, /\b(home|homes|house|houses|property|properties|flat|flats|option|options|project|projects|villas?|apartments?)\b/)) {
        return otherHomesAnswer(prefs, history);
    }
    // 8. A property search ("2 BHK in OMR under 60 lakhs")
    if (hasFilters(found)) {
        // "all" / "any" = only what this message asks; otherwise remembered details are used too
        let filters = filtersFrom(prefs);
        let intro = "Yes! ";
        const remembered = Object.keys(filtersFrom(prefs)).length > Object.keys(filtersFrom(updatePrefs(cleanPrefs({}), found))).length;
        if (has(text, /\b(all|any|every)\b/)) {
            filters = filtersFrom(updatePrefs(cleanPrefs({}), found));
        } else if (remembered) {
            intro = "Based on what you've told me, ";
        }
        return searchAnswer(filters, intro);
    }
    if (found.chennai) {
        const answer = overviewAnswer(cleanPrefs({}), name);
        answer.text = "Yes! All our homes are in Chennai. " + answer.text.replace(/^Great question[^!]*! /, "");
        return answer;
    }
    // 9. Any other FAQ question
    if (goodFaq) {
        return faqAnswer(best.entry, prefs, name);
    }
    // 10. A general "I want a home" message
    if (has(text, /\b(home|homes|house|houses|property|properties|flat|flats)\b/) && has(text, /\b(want|buy|need|looking|show|available|have|suggest|recommend|options)\b/)) {
        return overviewAnswer(prefs, name);
    }
    // 10b. Clearly not about homes (sport, films, news...): guide back politely
    if (OFF_TOPIC.test(text) && !DOMAIN.test(text)) {
        return offTopicAnswer(text);
    }
    // 11. About homes, but not something we know: say so honestly and offer a callback
    if (DOMAIN.test(text) || (best && best.score >= 0.3)) {
        return reply("That's a good question, but I don't have that specific detail on our website, and I don't want to guess. " +
            "I can pass your question to our property consultant, who will call you back with the answer. Just fill in the short form below. " +
            "Meanwhile, I can show you homes by area, budget or BHK.", { form: "enquiry", formProperty: prefs.interest, noFollowUp: true, unanswered: "unknown" });
    }
    // 12. Not about homes at all
    return offTopicAnswer(text);
}

// Topics that are clearly not about homes
const OFF_TOPIC = /\b(cricket|match|ipl|football|movie|movies|film|cinema|actor|song|songs|music|news|politics|election|weather|recipe|cook|joke|jokes|game|games|stock|stocks|shares|bitcoin|crypto|horoscope|homework)\b/;

function offTopicAnswer(text) {
    let topic = "";
    if (has(text, /\bweather|rain|temperature\b/)) topic = " I don't have live weather information.";
    // The admin panel (Chatbot > Settings > Fallback message) can change this reply
    const custom = require("./content-store.service.js").getChatbotSettings().fallbackMessage;
    let fallbackText = "I'm sorry, I can only help with ABI Estates' homes and home buying." + topic +
        " Can I help you find a home in Chennai? Tell me the area, budget or BHK you have in mind.";
    if (custom) {
        fallbackText = custom;
    }
    return reply(fallbackText,
        { suggestions: ["What properties are available?", "Homes under ₹60 L", "Tell me about your company."], noFollowUp: true, unanswered: "off_topic" });
}

/* answer(messages, customer)
     messages: the conversation [{ role, content }], the last one is the customer's question
     customer: { name, prefs } kept by the chat window for THIS conversation
   Returns the same shape as the AI answer, plus "details" (the customer's needs). */
function answer(rawMessages, customer) {
    const history = cleanHistory(rawMessages);
    let question = "";
    if (history.length > 0 && history[history.length - 1].role === "user") {
        question = history.pop().content;
    }
    const info = customer || {};
    // The browser may send the remembered needs; otherwise they are read from the chat itself
    let prefs = null;
    if (info.prefs) {
        prefs = cleanPrefs(info.prefs);
    } else {
        prefs = prefsFromHistory(history);
    }
    const name = cleanName(info.name);

    const result = chooseAnswer(question, history, prefs, name);

    // Ask one follow-up question (never one already answered or asked before)
    let text = result.text;
    if (!result.noFollowUp && !result.form && (result.slugs.length > 0 || result.total === 0)) {
        const next = nextQuestion(prefs, history);
        if (next) {
            text += "\n\n" + next.text;
        }
    }
    let suggestions = result.suggestions;
    if (suggestions.length === 0) {
        suggestions = suggestionsFor(prefs, result);
    }
    let formType = "enquiry";
    if (result.form === "site_visit") formType = "site_visit";

    return {
        ok: true,
        reply: text,
        properties: result.slugs.map(properties.cardFor).filter(function (card) { return card !== null; }),
        suggestions: suggestions,
        showEnquiryForm: result.form !== "",
        enquiryProperty: result.formProperty || "",
        enquiryType: formType,
        details: detailsFor(prefs),
        source: "smart",
        // For the admin panel: questions it could not answer, and the homes the visitor is interested in
        unanswered: result.unanswered || "",
        interestSlugs: interestSlugs(result),
        siteVisitRequested: result.form === "site_visit" || result.siteVisit === true
    };
}

// The homes this answer is about (saved on the conversation as "interested in")
function interestSlugs(result) {
    if (result.focusSlug) return [result.focusSlug];
    if (result.slugs.length === 1) return result.slugs.slice();
    return [];
}

// The customer's needs from the whole chat (used for AI answers, to save on the conversation)
function detailsFromHistory(rawMessages) {
    return detailsFor(prefsFromHistory(cleanHistory(rawMessages)));
}

// The customer's needs from one message (used with the AI answer too)
function detailsFromMessage(rawMessages, customer) {
    const history = cleanHistory(rawMessages);
    const prefs = cleanPrefs((customer || {}).prefs);
    if (history.length > 0 && history[history.length - 1].role === "user") {
        const question = history.pop();
        const text = normalise(question.content, true);
        const lastAssistant = history.filter(function (m) { return m.role === "assistant"; }).map(function (m) { return m.content; }).pop() || "";
        const found = understand(text);
        answerToFollowUp(lastQuestionAsked(lastAssistant), text, prefs, found);
        updatePrefs(prefs, found);
        const timeline = findTimeline(text, true);
        if (timeline !== "") prefs.timeline = timeline;
    }
    return detailsFor(prefs);
}

// The FAQ as plain text for the AI (only answers that do not need live data)
function faqText() {
    return faq.filter(function (entry) {
        return entry.answer !== "";
    }).map(function (entry) {
        return "Q: " + entry.questions[0] + "\nA: " + fill(entry.answer);
    }).join("\n");
}

module.exports = {
    rebuild: rebuild,
    answer: answer,
    detailsFromHistory: detailsFromHistory,
    detailsFromMessage: detailsFromMessage,
    cleanPrefs: cleanPrefs,
    faqText: faqText,
    FOLLOW_UPS: FOLLOW_UPS,
    // for tests
    normalise: normalise,
    understand: understand,
    matchFaq: matchFaq
};
