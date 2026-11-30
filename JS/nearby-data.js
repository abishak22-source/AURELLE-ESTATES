/* =====================================================================
   ABI ESTATES - NEARBY FACILITIES (nearby-data.js)

   Used by:
   - every property card (small "Nearby" chips, built in core.js part 10)
   - the property details page ("What's nearby", JS/property-details.js)

   HONEST DATA RULES (please keep them):
   - The homes in properties-data.js are sample listings without exact
     addresses, so this file NEVER says how far a place is.
   - "places" only lists well-known public landmarks in or around each
     neighbourhood. Check them before going live and add or remove names.
   - Real distances come from Google Maps: every facility has a link that
     searches for the nearest places (or the route, for the airport) from
     the home's neighbourhood.
   - When you add a real home with a real address, you can add verified
     places with their distance, for example "Kotturpuram Tree Park · 1.2 km".
   ===================================================================== */

window.NEARBY = {

    /* 1. FACILITY TYPES
       key      = short name (used in "places" below)
       label    = text shown on the page
       short    = shorter text for the small chips on the property cards
       icon     = icon name from IMAGES/icons (see ICONS in CSS/premium.css)
       search   = what Google Maps searches for near the home
       route    = (airport only) Google Maps shows the route + distance to this place
       onCard   = true -> also shown as a chip on every property card
       featured = true -> highlighted with a gold border on the details page */
    types: [
        { key: "parks",     label: "Children's parks & play areas", short: "Parks",     icon: "park",      search: "children's park playground", onCard: true, featured: true },
        { key: "schools",   label: "Schools & colleges",            short: "Schools",   icon: "school",    search: "schools and colleges",       onCard: true },
        { key: "hospitals", label: "Hospitals & clinics",           short: "Hospitals", icon: "hospital",  search: "hospital",                   onCard: true, featured: true },
        { key: "airport",   label: "Airport",                       short: "Airport",   icon: "plane",     route: "Chennai International Airport", onCard: true, featured: true },
        { key: "rail",      label: "Railway & metro stations",      short: "Rail",      icon: "train",     search: "railway station metro station", onCard: true, featured: true },
        { key: "bus",       label: "Bus stops",                     short: "Bus",       icon: "bus",       search: "bus stop",                   featured: true },
        { key: "it",        label: "IT parks & tech companies",     short: "IT parks",  icon: "laptop",    search: "IT park",                    onCard: true, featured: true },
        { key: "business",  label: "Business hubs & major offices", short: "Business",  icon: "briefcase", search: "business centre corporate office" },
        { key: "shopping",  label: "Malls & supermarkets",          short: "Shopping",  icon: "bag",       search: "shopping mall supermarket" },
        { key: "food",      label: "Restaurants & entertainment",   short: "Dining",    icon: "food",      search: "restaurants" }
    ],

    /* 2. WELL-KNOWN PLACES IN OR AROUND EACH NEIGHBOURHOOD (names only, no distances)
       The neighbourhood names match "area" in properties-data.js. */
    places: {
        "adyar": {
            parks: ["Tholkappia Poonga (Adyar Eco Park)", "Theosophical Society gardens"],
            schools: ["IIT Madras", "Anna University"],
            hospitals: ["Cancer Institute (WIA), Adyar", "Fortis Malar Hospital"],
            rail: ["Kasturba Nagar MRTS", "Indira Nagar MRTS"],
            bus: ["Adyar bus depot (MTC)"],
            it: ["Tidel Park, Taramani"]
        },
        "besant-nagar": {
            parks: ["Elliot's Beach"],
            schools: ["Kalakshetra Foundation"],
            rail: ["Thiruvanmiyur MRTS"],
            bus: ["Besant Nagar bus terminus (MTC)"],
            it: ["Tidel Park, Taramani"]
        },
        "ecr": {
            parks: ["VGP Universal Kingdom", "MGM Dizzee World"],
            food: ["DakshinaChitra heritage museum", "Muttukadu Boat House"]
        },
        "omr": {
            schools: ["Sathyabama Institute of Science and Technology"],
            hospitals: ["Gleneagles Global Health City, Perumbakkam"],
            it: ["SIPCOT IT Park, Siruseri", "ELCOT SEZ, Sholinganallur", "Tidel Park, Taramani"],
            shopping: ["Marina Mall, Egattur"]
        },
        "nungambakkam": {
            schools: ["Loyola College", "Women's Christian College"],
            hospitals: ["Apollo Hospitals, Greams Road"],
            rail: ["Nungambakkam railway station"],
            business: ["Anna Salai (Mount Road) business district"],
            shopping: ["Express Avenue, Royapettah"]
        },
        "kilpauk": {
            hospitals: ["Government Kilpauk Medical College Hospital"]
        },
        "kotturpuram": {
            parks: ["Kotturpuram Tree Park"],
            schools: ["Anna Centenary Library"],
            rail: ["Kotturpuram MRTS"]
        },
        "alwarpet": {
            parks: ["Semmozhi Poonga"],
            rail: ["Teynampet metro station"]
        },
        "mylapore": {
            parks: ["Nageswara Rao Park", "Marina Beach"],
            schools: ["Vivekananda College"],
            rail: ["Thirumayilai MRTS"],
            food: ["Kapaleeshwarar Temple and Mylapore market streets"]
        }
    }
};

/* 3. GOOGLE MAPS LINK for one facility type near a neighbourhood.
   type     = one item from window.NEARBY.types
   location = the home's location text, e.g. "Adyar" or "East Coast Road" */
window.nearbyMapLink = function (type, location) {
    const place = location + ", Chennai";

    // Airport: show the route, so Google Maps gives the real distance and time
    if (type.route) {
        return "https://www.google.com/maps/dir/?api=1&origin=" + encodeURIComponent(place) +
            "&destination=" + encodeURIComponent(type.route);
    }

    // Everything else: search for the nearest places
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(type.search + " near " + place);
};
