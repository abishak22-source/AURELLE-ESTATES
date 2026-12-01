/* =====================================================================
   PROPERTY SERVICE (backend/services/property.service.js)

   Everything about the homes. The homes are kept by content-store.service.js:
   the Supabase "properties" table, or JS/properties-data.js until that
   table is set up. propertyListings below is that same list (its contents
   are swapped when the admin panel changes a home).
   Used by:
      - the /api/properties routes (search page, property detail page)
      - the AI chat tools (search_properties, get_property_details)
   ===================================================================== */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { propertyListings, homeMatchesFilters } = require("../../JS/properties-data.js");
const knowledge = require("./knowledge.service.js");

/* ---------- NEARBY LANDMARKS ----------
   JS/nearby-data.js (a browser file) lists well-known places per area code,
   e.g. NEARBY.places.adyar.hospitals = ["Fortis Malar Hospital", ...].
   Names only - the website never states distances, so neither does the chat. */
let NEARBY = { types: [], places: {} };
try {
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "..", "JS", "nearby-data.js"), "utf8"), sandbox);
    NEARBY = sandbox.window.NEARBY || NEARBY;
} catch (error) {
    console.warn("Nearby landmarks could not be read: " + error.message);
}

// { "Parks": ["Tholkappia Poonga"], "Hospitals": [...] } for a home's area ({} if none are listed)
function nearbyFor(home) {
    const places = NEARBY.places[home.area] || {};
    const result = {};
    (NEARBY.types || []).forEach(function (type) {
        if (places[type.key] && places[type.key].length > 0) {
            result[type.short || type.label] = places[type.key];
        }
    });
    return result;
}

// Every searchable word of a home: highlights (amenities) AND specifications
function featureText(home) {
    const specs = (home.specifications || []).map(function (spec) {
        return spec.label + " " + spec.value;
    });
    return (home.highlights || []).concat(specs).join(" ");
}

// Lookups made from the homes. rebuild() fills them again after every change.
let homesBySlug = {};
const AREAS = [];
const TYPES = [];
const STATUSES = ["Ready to move", "Under construction", "Ready to register", "Sold out"];

function rebuild() {
    homesBySlug = {};
    AREAS.splice(0, AREAS.length);
    TYPES.splice(0, TYPES.length);
    propertyListings.forEach(function (home) {
        homesBySlug[home.slug] = home;
        if (home.area && AREAS.indexOf(home.area) === -1) {
            AREAS.push(home.area);
        }
        if (TYPES.indexOf(home.type) === -1) {
            TYPES.push(home.type);
        }
    });
}
rebuild();


/* ---------- PRICES ---------- */

// "₹3.55 Cr" -> 355, "₹80 L" -> 80, "INR 4.6 Cr" -> 460 (price in lakh; 100 lakh = 1 crore)
function priceInLakh(price) {
    if (price === undefined || price === null) {
        return null;
    }
    const match = String(price).match(/([0-9]+(?:\.[0-9]+)?)\s*(Cr|L)/i);
    if (!match) {
        return null;
    }
    const amount = parseFloat(match[1]);
    if (match[2].toLowerCase() === "cr") {
        return Math.round(amount * 100);
    }
    return Math.round(amount);
}


/* ---------- WEBSITE API (unchanged behaviour) ---------- */

// Same rule as the Find a home page (homeMatchesFilters in properties-data.js)
function filterForWebsite(filters) {
    return propertyListings.filter(function (home) {
        return homeMatchesFilters(home, filters);
    });
}

function findBySlug(slug) {
    return homesBySlug[slug] || null;
}


/* ---------- AI CHAT TOOLS ---------- */

// The flash offer price, if this home is on offer today
function offerFor(home) {
    const offer = knowledge.getActiveOffer();
    if (offer && offer.propertySlug === home.slug) {
        return offer;
    }
    return null;
}

// Short version of a home for search results
function summary(home) {
    const offer = offerFor(home);
    const item = {
        slug: home.slug,
        name: home.name,
        location: home.location,
        area: home.area,
        type: home.typeLabel,
        bedrooms: home.bedrooms,
        size: home.size,
        price: home.price,
        price_lakh: priceInLakh(home.price),
        status: home.status,
        highlights: home.highlights
    };
    if (home.possession) {
        item.possession = home.possession;
    }
    if (home.featured) {
        item.featured = true;
    }
    if (offer) {
        item.flash_offer_price = offer.offerPrice;
    }
    return item;
}

// Full version of a home (for details and comparisons)
function details(home) {
    const item = summary(home);
    item.bathrooms = home.bathrooms;
    item.tag = home.tag;
    item.description = home.description;
    item.size_sqft = home.sizeSqft || null;
    // Extra facts added in the admin panel, e.g. Facing: East, Floor: 4th of 12, Car parking: 2 covered
    item.specifications = home.specifications || [];
    item.photos = 1 + (Array.isArray(home.gallery) ? home.gallery.length : 0);
    // Well-known places in the area (names only, NOT distances from the home)
    item.nearby_landmarks = nearbyFor(home);
    const offer = offerFor(home);
    if (offer) {
        item.flash_offer = {
            price: offer.offerPrice,
            saving: offer.saving,
            perks: offer.perks,
            valid_until: offer.endsOn
        };
    }
    return item;
}

// Make a number from the AI's input, or null if it is missing or not a number
function numberOrNull(value) {
    if (value === undefined || value === null || value === "") {
        return null;
    }
    const number = Number(value);
    if (isNaN(number)) {
        return null;
    }
    return number;
}

/* Search the homes. Every filter is optional. Returns { total, homes }.
   filters: area, type, bedrooms (5 = 5 or more), min_price_lakh, max_price_lakh,
            status, keyword (name, place, amenity...), sort, limit */
function search(filters) {
    const input = filters || {};
    const bedrooms = numberOrNull(input.bedrooms);
    const minPrice = numberOrNull(input.min_price_lakh);
    const maxPrice = numberOrNull(input.max_price_lakh);
    let keyword = "";
    if (typeof input.keyword === "string") {
        keyword = input.keyword.trim().toLowerCase();
    }

    let results = propertyListings.filter(function (home) {
        if (input.area && home.area !== input.area) {
            return false;
        }
        if (input.type && home.type !== input.type) {
            return false;
        }
        if (input.status && home.status !== input.status) {
            return false;
        }
        // Sold-out homes are not offered to visitors (unless they ask for sold-out homes)
        if (!input.status && home.status === "Sold out") {
            return false;
        }
        if (bedrooms !== null) {
            if (bedrooms >= 5) {
                if (home.bedrooms < 5) {
                    return false;
                }
            } else if (home.bedrooms !== bedrooms) {
                return false;
            }
        }
        const price = priceInLakh(home.price);
        if (minPrice !== null && price < minPrice) {
            return false;
        }
        if (maxPrice !== null && price > maxPrice) {
            return false;
        }
        if (keyword !== "") {
            const text = [home.name, home.location, home.typeLabel, home.tag, home.description, featureText(home)].join(" ").toLowerCase();
            if (text.indexOf(keyword) === -1) {
                return false;
            }
        }
        return true;
    });

    // Sort: cheapest first, most expensive first, or featured homes first (default)
    if (input.sort === "price_low_to_high") {
        results.sort(function (a, b) { return priceInLakh(a.price) - priceInLakh(b.price); });
    } else if (input.sort === "price_high_to_low") {
        results.sort(function (a, b) { return priceInLakh(b.price) - priceInLakh(a.price); });
    } else {
        results.sort(function (a, b) {
            let scoreA = 0;
            let scoreB = 0;
            if (a.featured) { scoreA = 1; }
            if (b.featured) { scoreB = 1; }
            return scoreB - scoreA;
        });
    }

    let limit = numberOrNull(input.limit);
    if (limit === null || limit < 1) {
        limit = 6;
    }
    // At most 10 for the AI; "noLimit" is only used inside the backend ("other homes")
    if (limit > 10 && input.noLimit !== true) {
        limit = 10;
    }

    return {
        total: results.length,
        homes: results.slice(0, limit).map(summary)
    };
}

// Full details for up to 4 homes (unknown slugs are reported back, not guessed)
function getDetails(slugs) {
    const found = [];
    const notFound = [];
    if (Array.isArray(slugs)) {
        slugs.slice(0, 4).forEach(function (slug) {
            if (homesBySlug[slug]) {
                found.push(details(homesBySlug[slug]));
            } else {
                notFound.push(slug);
            }
        });
    }
    return { homes: found, not_found: notFound };
}

// What the chat window needs to draw a home card
function cardFor(slug) {
    const home = homesBySlug[slug];
    if (!home) {
        return null;
    }
    const offer = offerFor(home);
    let offerPrice = "";
    if (offer) {
        offerPrice = offer.offerPrice;
    }
    return {
        slug: home.slug,
        name: home.name,
        location: home.location,
        typeLabel: home.typeLabel,
        bedrooms: home.bedrooms,
        size: home.size,
        price: home.price,
        status: home.status,
        possession: home.possession || "",
        image: home.image,          // file name only; the website adds the IMAGES/ folder
        imageText: home.imageText,
        offerPrice: offerPrice
    };
}

// Numbers for the AI's overview (price range, homes per area...)
function overview() {
    const areas = {};       // e.g. areas.omr = { count: 16, places: ["Padur, OMR", ...] }
    const byType = {};
    const byBedrooms = {};
    let cheapest = null;
    let dearest = null;
    propertyListings.forEach(function (home) {
        if (!areas[home.area]) {
            areas[home.area] = { count: 0, places: [] };
        }
        areas[home.area].count += 1;
        if (areas[home.area].places.indexOf(home.location) === -1) {
            areas[home.area].places.push(home.location);
        }
        byType[home.typeLabel] = (byType[home.typeLabel] || 0) + 1;
        let rooms = home.bedrooms + " BHK";
        if (home.type === "plot") {
            rooms = "plots";
        } else if (home.bedrooms >= 5) {
            rooms = "5+ BHK";
        }
        byBedrooms[rooms] = (byBedrooms[rooms] || 0) + 1;
        if (!cheapest || priceInLakh(home.price) < priceInLakh(cheapest.price)) {
            cheapest = home;
        }
        if (!dearest || priceInLakh(home.price) > priceInLakh(dearest.price)) {
            dearest = home;
        }
    });
    return {
        total: propertyListings.length,
        areas: areas,
        typeCounts: byType,
        bedroomCounts: byBedrooms,
        cheapest: cheapest,
        dearest: dearest
    };
}

module.exports = {
    rebuild: rebuild,
    nearbyFor: nearbyFor,
    featureText: featureText,
    AREAS: AREAS,
    TYPES: TYPES,
    STATUSES: STATUSES,
    priceInLakh: priceInLakh,
    filterForWebsite: filterForWebsite,
    findBySlug: findBySlug,
    search: search,
    getDetails: getDetails,
    cardFor: cardFor,
    overview: overview
};
