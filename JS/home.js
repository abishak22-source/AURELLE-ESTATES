/* =====================================================================
   ABI ESTATES - HOME PAGE JAVASCRIPT (home.js)

   Only used by the home page (index.html). Loaded after core.js.
      1. CAROUSEL HELPER     - one sliding row with arrows (used by parts 2 and 7)
      2. SEARCH + COLLECTION - the search panel and the row of home cards with tabs
      3. MOUSE EFFECTS       - hero light and card tilt (mouse screens only)
      4. PAGE START          - numbers, lowest price, first cards
      5. PROMO POPUP         - welcome offer, shown once per browser session
      6. SPECIAL OFFERS      - offer cards built from site-config.js
      7. CUSTOMER REVIEWS    - review cards built from site-config.js
      8. NEARBY FACILITIES   - nearby facility links follow the chosen area

   Shared parts (menu, header, scroll reveal, property card) are in core.js.
   The enquiry forms are sent by enquiry.js. The homes come from
   properties-data.js.

   HOW THE HTML, CSS AND JAVASCRIPT WORK TOGETHER
   - JavaScript finds an HTML element, usually by its id:
         document.getElementById("property-grid")
   - Then it adds or removes a CSS class:
         element.classList.add("active")
   - The CSS file decides what that class looks like.
   ===================================================================== */

const prefersLessMotion = window.ABI.prefersLessMotion;   // set in core.js
const properties = window.propertyListings;               // from properties-data.js (all homes)
const siteConfig = window.SITE_CONFIG;                    // from site-config.js

// "featured: true" homes in properties-data.js
const featuredProperties = properties.filter(function (property) {
    return property.featured === true;
});

// Homes under the price limit (affordableLimitCr in site-config.js), cheapest first
const affordableProperties = properties.filter(function (property) {
    return window.ABI.isAffordable(property);
});

// "9 featured homes · 128 in total"
function featuredMessage() {
    return featuredProperties.length + " featured homes · " + properties.length + " in total";
}

// Turn a number into two digits: 3 -> "03"
function twoDigits(number) {
    return String(number).padStart(2, "0");
}


/* =====================================================================
   1. CAROUSEL HELPER
   A carousel is a row of cards that scrolls sideways:
   - visitors can swipe (phones), drag the scroll bar, use Shift + mouse wheel,
     or press the arrow buttons;
   - the CSS (premium.css, "CAROUSEL") makes the cards snap into place.
   track   = the scrolling row
   prev    = the left arrow button, next = the right arrow button
   counter = (optional) the "01 - 03 / 09" text
   ===================================================================== */
function setupCarousel(track, prev, next, counter) {

    // How far one arrow press moves: the width of the visible cards
    function stepSize() {
        return track.clientWidth * 0.92;
    }

    // Grey out an arrow when there is nothing more to see on that side,
    // and update the "01 - 03 / 09" counter
    function updateArrows() {
        const maxScroll = track.scrollWidth - track.clientWidth;
        if (track.scrollLeft <= 4) {
            prev.disabled = true;
        } else {
            prev.disabled = false;
        }
        if (track.scrollLeft >= maxScroll - 4) {
            next.disabled = true;
        } else {
            next.disabled = false;
        }

        if (counter) {
            const cards = track.children;
            const total = cards.length;
            if (total === 0 || !cards[0].offsetWidth) {
                counter.textContent = "00 / 00";
                return;
            }
            // card width + the gap between cards
            const cardStep = cards[0].offsetWidth + parseFloat(getComputedStyle(track).columnGap || 0);
            const first = Math.round(track.scrollLeft / cardStep) + 1;
            const visible = Math.max(1, Math.round(track.clientWidth / cardStep));
            const last = Math.min(first + visible - 1, total);
            if (first === last) {
                counter.textContent = twoDigits(first) + " / " + twoDigits(total);
            } else {
                counter.textContent = twoDigits(first) + " - " + twoDigits(last) + " / " + twoDigits(total);
            }
        }
    }

    prev.addEventListener("click", function () {
        track.scrollBy({ left: -stepSize(), behavior: "smooth" });
    });
    next.addEventListener("click", function () {
        track.scrollBy({ left: stepSize(), behavior: "smooth" });
    });

    // Left and right arrow keys work when the row has keyboard focus
    track.addEventListener("keydown", function (event) {
        if (event.key === "ArrowRight") {
            event.preventDefault();
            next.click();
        }
        if (event.key === "ArrowLeft") {
            event.preventDefault();
            prev.click();
        }
    });

    track.addEventListener("scroll", updateArrows, { passive: true });
    window.addEventListener("resize", updateArrows);

    // Give back a function that other parts call after they change the cards
    return function refresh() {
        track.scrollLeft = 0;
        updateArrows();
    };
}


/* =====================================================================
   2. SEARCH + COLLECTION
   The search panel on the first screen opens the Find a home page with the
   chosen filters. The collection (page 2) shows homes in a sliding row:
   3 cards at a time on desktop, 2 on tablets, 1 on phones.
   The tabs choose the homes: Featured / Under ₹2 Cr / All homes.
   To add or change homes, edit properties-data.js (not this file).
   ===================================================================== */
const propertyGrid = document.getElementById("property-grid");
const collectionCount = document.getElementById("collection-count");
const collectionTabs = document.querySelectorAll(".collection-tab");
const searchForm = document.getElementById("property-search");
const locationFilter = document.getElementById("location-filter");
const typeFilter = document.getElementById("type-filter");
const bedroomFilter = document.getElementById("bedroom-filter");
const searchMessage = document.getElementById("search-message");
const resetSearchButton = document.getElementById("reset-search");

const refreshCollection = setupCarousel(
    propertyGrid,
    document.getElementById("collection-prev"),
    document.getElementById("collection-next"),
    collectionCount
);

// Show a list of homes in the sliding row
function showProperties(propertyList) {
    // Nothing to show: a friendly message instead of cards
    if (propertyList.length === 0) {
        propertyGrid.innerHTML = '<p class="property-empty">No residences to show here yet.</p>';
        refreshCollection();
        return; // stop here
    }

    // Build the HTML for every card (createPropertyCard is in core.js)
    let cardsHTML = "";
    propertyList.forEach(function (property) {
        cardsHTML += window.ABI.createPropertyCard(property, false);
    });
    propertyGrid.innerHTML = cardsHTML;

    // Cards in a sideways row are shown straight away (no scroll fade-in),
    // so cards that start off-screen are never left invisible
    propertyGrid.querySelectorAll(".property-card").forEach(function (card) {
        card.classList.remove("reveal");
        addCardTilt(card);   // hover tilt (part 3 below)
    });
    refreshCollection();
}

// Which list each tab shows (the names match data-collection="..." in index.html)
function listForTab(name) {
    if (name === "affordable") {
        return affordableProperties;
    }
    if (name === "all") {
        return properties;
    }
    return featuredProperties;
}

// Tabs: mark the pressed tab as active and show its homes
collectionTabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
        collectionTabs.forEach(function (otherTab) {
            otherTab.classList.remove("active");
            otherTab.setAttribute("aria-pressed", "false");
        });
        tab.classList.add("active");
        tab.setAttribute("aria-pressed", "true");
        showProperties(listForTab(tab.getAttribute("data-collection")));
    });
});

// Open the dedicated Find a Home page and carry the selected filters across.
searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
    const filters = new URLSearchParams();
    if (locationFilter.value !== "all") filters.set("area", locationFilter.value);
    if (typeFilter.value !== "all") filters.set("type", typeFilter.value);
    if (bedroomFilter.value !== "all") filters.set("bedrooms", bedroomFilter.value);

    const query = filters.toString();
    window.location.href = "PAGES/search/" + (query ? "?" + query : "");
});

// Clear every filter and bring the featured collection back
resetSearchButton.addEventListener("click", function () {
    searchForm.reset();
    collectionTabs[0].click();   // the "Featured" tab
    searchMessage.textContent = featuredMessage();
});


/* =====================================================================
   3. MOUSE EFFECTS
   Only on screens with a mouse, and not for visitors who prefer less motion.
   ===================================================================== */
const hasMouse = window.matchMedia("(pointer: fine)").matches;
const useMouseEffects = hasMouse && !prefersLessMotion;
const hero = document.getElementById("hero");

// a) Soft light in the hero that follows the mouse
if (useMouseEffects) {
    hero.addEventListener("mousemove", function (event) {
        const box = hero.getBoundingClientRect();
        // mouse position measured from the top-left corner of the hero
        hero.style.setProperty("--spot-x", (event.clientX - box.left) + "px");
        hero.style.setProperty("--spot-y", (event.clientY - box.top) + "px");
    });

    // When the mouse leaves, move the light back to its starting place
    hero.addEventListener("mouseleave", function () {
        hero.style.setProperty("--spot-x", "72%");
        hero.style.setProperty("--spot-y", "40%");
    });
}

// b) Property cards tilt slightly towards the mouse
function addCardTilt(card) {
    if (!useMouseEffects) {
        return; // do nothing on touch screens
    }

    card.addEventListener("mousemove", function (event) {
        const box = card.getBoundingClientRect();
        // x and y go from -0.5 (left/top edge) to 0.5 (right/bottom edge)
        const x = (event.clientX - box.left) / box.width - 0.5;
        const y = (event.clientY - box.top) / box.height - 0.5;

        // Change 3.5 and 4.5 to make the tilt stronger (bigger) or softer (smaller)
        card.style.setProperty("--tilt-x", (-y * 3.5) + "deg");
        card.style.setProperty("--tilt-y", (x * 4.5) + "deg");
    });

    card.addEventListener("mouseleave", function () {
        card.style.setProperty("--tilt-x", "0deg");
        card.style.setProperty("--tilt-y", "0deg");
    });
}


/* =====================================================================
   4. PAGE START
   ===================================================================== */

// Numbers in "Why ABI Estates" and the "128 homes" card on the welcome
// photo: counted from the listings, so they stay correct when homes are added.
// core.js then counts them up on screen.
const usedAreas = [];
const usedTypes = [];
properties.forEach(function (property) {
    if (!usedAreas.includes(property.area)) {
        usedAreas.push(property.area);
    }
    if (!usedTypes.includes(property.type)) {
        usedTypes.push(property.type);
    }
});
const statValues = { homes: properties.length, areas: usedAreas.length, types: usedTypes.length };
document.querySelectorAll("[data-stat]").forEach(function (element) {
    element.setAttribute("data-count", statValues[element.getAttribute("data-stat")]);
});

// Numbers on the tabs: "Featured 9", "Under ₹2 Cr 25", "All homes 128"
document.getElementById("count-featured").textContent = featuredProperties.length;
document.getElementById("count-affordable").textContent = affordableProperties.length;
document.getElementById("count-all").textContent = properties.length;

// "Under ₹2 Cr" tab text follows affordableLimitCr in site-config.js
const affordableTab = document.querySelector('[data-collection="affordable"]');
if (siteConfig && siteConfig.affordableLimitCr) {
    affordableTab.firstChild.textContent = "Under ₹" + siteConfig.affordableLimitCr + " Cr ";
}

// "Homes from ₹38 L" under the search panel: the cheapest home in the list
let cheapestHome = properties[0];
properties.forEach(function (property) {
    if (priceToNumber(property.price) < priceToNumber(cheapestHome.price)) {
        cheapestHome = property;
    }
});
document.getElementById("lowest-price").textContent = cheapestHome.price;

// Price text -> number in lakh, only used to compare prices: "₹1.2 Cr" -> 120, "₹38 L" -> 38
function priceToNumber(priceText) {
    const number = parseFloat(String(priceText).replace(/[^0-9.]/g, ""));
    if (String(priceText).indexOf("Cr") !== -1) {
        return number * 100;
    }
    return number;
}

// Show the featured homes
showProperties(featuredProperties);
searchMessage.textContent = featuredMessage();


/* =====================================================================
   5. PROMO POPUP
   The welcome offer in index.html (part 10). Styled in CSS/premium.css (part 17).
   - Opens by itself a moment after the page loads.
   - Shows once per browser session: sessionStorage remembers it until the
     browser (or tab) is closed, so moving between pages does not open it
     again. A new visit in a new browser session shows it again.
   - Closes with the red X, the Escape key, or a click on the dark overlay.
     Clicks inside the white window do not close it.
   ===================================================================== */
const promoPopup = document.getElementById("promo-popup");
const promoPopupClose = document.getElementById("promo-popup-close");
const promoPopupCta = document.getElementById("promo-popup-cta");

const promoPopupDelay = 700;                    // wait before opening, in milliseconds (1000 = 1 second)
const promoPopupStorageKey = "abiPromoPopupSeen"; // change this name to show the popup again to visitors who already saw it
let promoPopupLastFocus = null;                 // the element that had focus before the popup opened

// Has the popup already been shown in this browser session?
function promoPopupWasSeen() {
    try {
        if (sessionStorage.getItem(promoPopupStorageKey) === "yes") {
            return true;
        }
        return false;
    } catch (error) {
        // Some private windows block storage: just show the popup
        return false;
    }
}

// Remember that the popup was shown in this session
function rememberPromoPopup() {
    try {
        sessionStorage.setItem(promoPopupStorageKey, "yes");
    } catch (error) {
        // Storage blocked: nothing to remember, the popup still works
    }
}

// "inert" makes the page behind the popup unclickable and skips it with the Tab key
function setPageBehindPopup(isBlocked) {
    const pageParts = document.body.children;
    for (let i = 0; i < pageParts.length; i++) {
        if (pageParts[i] !== promoPopup) {
            if (isBlocked) {
                pageParts[i].setAttribute("inert", "");
            } else {
                pageParts[i].removeAttribute("inert");
            }
        }
    }
}

function openPromoPopup() {
    promoPopupLastFocus = document.activeElement;

    // Stop the page behind from scrolling. The scroll bar disappears, so add
    // the same space on the right to stop the page from jumping sideways.
    const scrollBarWidth = window.innerWidth - document.documentElement.clientWidth;
    if (scrollBarWidth > 0) {
        document.body.style.paddingRight = scrollBarWidth + "px";
    }
    document.documentElement.classList.add("promo-popup-locked");

    promoPopup.classList.add("is-open");   // CSS fades and grows it in
    setPageBehindPopup(true);
    rememberPromoPopup();

    // Move keyboard focus to the close button (after the popup becomes visible)
    window.setTimeout(function () {
        promoPopupClose.focus({ preventScroll: true });
    }, 60);
}

function closePromoPopup() {
    if (!promoPopup.classList.contains("is-open")) {
        return;   // already closed
    }
    promoPopup.classList.remove("is-open");   // CSS fades it out
    setPageBehindPopup(false);

    // Let the page scroll again
    document.documentElement.classList.remove("promo-popup-locked");
    document.body.style.paddingRight = "";

    // Give focus back to where the visitor was
    if (promoPopupLastFocus && promoPopupLastFocus.focus) {
        promoPopupLastFocus.focus({ preventScroll: true });
    }
}

if (promoPopup && promoPopupClose) {
    // Red X button
    promoPopupClose.addEventListener("click", closePromoPopup);

    // Click on the dark overlay (outside the white window) closes it.
    // A click inside the window has a different "target", so it stays open.
    promoPopup.addEventListener("click", function (event) {
        if (event.target === promoPopup) {
            closePromoPopup();
        }
    });

    // Escape key closes it
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            closePromoPopup();
        }
    });

    // The "Arrange a private viewing" link also closes it before leaving the page
    if (promoPopupCta) {
        promoPopupCta.addEventListener("click", closePromoPopup);
    }

    // Open it once per browser session
    if (!promoPopupWasSeen()) {
        window.setTimeout(openPromoPopup, promoPopupDelay);
    }
}
/* 5. PROMO POPUP Ends Here */


/* =====================================================================
   6. SPECIAL OFFERS
   Builds the offer cards in index.html (part 3) from site-config.js:
   - flashOffer  (the same offer as the "FLASH OFFER" tab on every page)
   - launchOffer (the same offer as the promo popup)
   Change the offers in site-config.js, not here.
   ===================================================================== */
const offerGrid = document.getElementById("offer-grid");

// true when the offer's last day ("2026-12-31") has not passed yet
function offerStillRunning(endsOn) {
    if (!endsOn) {
        return true;
    }
    const lastDay = new Date(endsOn + "T23:59:59");
    return new Date() <= lastDay;
}

// "2026-12-31" -> "31 Dec 2026"
function readableDate(dateText) {
    return new Date(dateText + "T12:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function buildOfferCards() {
    if (!offerGrid || !siteConfig) {
        return;
    }
    let cardsHTML = "";

    // a) Flash offer: one home from properties-data.js at a lower price
    const flash = siteConfig.flashOffer;
    if (flash && flash.show && offerStillRunning(flash.endsOn)) {
        const home = properties.find(function (property) {
            return property.slug === flash.propertySlug;
        });
        if (home) {
            const detailLink = "PAGES/property/?slug=" + encodeURIComponent(home.slug);
            const dealLink = "PAGES/contact/?property=" + encodeURIComponent(home.name) + "#enquiry";
            let perks = "";
            flash.perks.forEach(function (perk) {
                perks += "<li>" + perk + "</li>";
            });
            cardsHTML += `
            <article class="offer-card">
                <a class="offer-image" href="${detailLink}">
                    <img src="${home.image}" alt="${home.imageText}" width="800" height="533" loading="lazy" decoding="async">
                    <span class="offer-badge">Save ${flash.saving}</span>
                </a>
                <div class="offer-body">
                    <p class="offer-label"><span class="icon icon-tag" aria-hidden="true"></span>Flash offer · ends ${readableDate(flash.endsOn)}</p>
                    <h3>${home.name}</h3>
                    <p class="offer-place">${home.location} · ${home.typeLabel}</p>
                    <p class="offer-prices"><s>${home.price}</s><strong>${flash.offerPrice}</strong></p>
                    <ul class="offer-perks">${perks}</ul>
                    <a class="offer-button" href="${dealLink}">Get this deal <span aria-hidden="true">&nearr;</span></a>
                </div>
            </article>`;
        }
    }

    // b) Launch offer: a new project at a launch price per sq.ft.
    const launch = siteConfig.launchOffer;
    if (launch && launch.show) {
        const launchLink = "PAGES/contact/?property=" + encodeURIComponent(launch.name) + "#enquiry";
        cardsHTML += `
            <article class="offer-card">
                <a class="offer-image" href="${launchLink}">
                    <img src="IMAGES/${launch.image}" alt="${launch.name}, ${launch.place}" width="800" height="533" loading="lazy" decoding="async">
                    <span class="offer-badge">${launch.label}</span>
                </a>
                <div class="offer-body">
                    <p class="offer-label"><span class="icon icon-tag" aria-hidden="true"></span>${launch.note}</p>
                    <h3>${launch.name}</h3>
                    <p class="offer-place">${launch.place} · ${launch.homes}</p>
                    <p class="offer-prices"><s>${launch.oldPrice}</s><strong>${launch.offerPrice}</strong></p>
                    <a class="offer-button" href="${launchLink}">Enquire now <span aria-hidden="true">&nearr;</span></a>
                </div>
            </article>`;
    }

    // c) The homes under the price limit: opens the "Under ₹2 Cr" tab above
    if (affordableProperties.length > 0) {
        cardsHTML += `
            <article class="offer-card offer-card-value">
                <div class="offer-body">
                    <p class="offer-label"><span class="icon icon-villa" aria-hidden="true"></span>Best value</p>
                    <h3>${affordableProperties.length} homes under ₹${siteConfig.affordableLimitCr} Cr</h3>
                    <p class="offer-place">Apartments, houses and plots across Chennai.</p>
                    <p class="offer-prices"><span>From</span><strong>${cheapestHome.price}</strong></p>
                    <a class="offer-button" href="#properties" data-open-affordable>See these homes <span aria-hidden="true">&darr;</span></a>
                </div>
            </article>`;
    }

    offerGrid.innerHTML = cardsHTML;

    // "See these homes" switches the collection to the "Under ₹2 Cr" tab
    const openAffordable = offerGrid.querySelector("[data-open-affordable]");
    if (openAffordable) {
        openAffordable.addEventListener("click", function () {
            affordableTab.click();
        });
    }
}

buildOfferCards();
/* 6. SPECIAL OFFERS Ends Here */


/* =====================================================================
   7. CUSTOMER REVIEWS
   Builds the review cards in index.html (part 4) from customerReviews in
   site-config.js. Only real reviews from real customers belong there.
   While the list is empty, the "coming soon" note stays and the carousel
   stays hidden.
   ===================================================================== */
const reviewList = (siteConfig && siteConfig.customerReviews) || [];
const reviewCarousel = document.getElementById("review-carousel");
const reviewTrack = document.getElementById("review-track");
const reviewsEmpty = document.getElementById("reviews-empty");

// 5 -> five gold stars, 4 -> four gold stars and one grey star
function starsHTML(rating) {
    let stars = "";
    for (let i = 1; i <= 5; i++) {
        if (i <= rating) {
            stars += '<span class="icon icon-star is-on"></span>';
        } else {
            stars += '<span class="icon icon-star"></span>';
        }
    }
    return '<span class="review-stars" role="img" aria-label="' + rating + ' out of 5 stars">' + stars + "</span>";
}

if (reviewList.length > 0 && reviewCarousel && reviewTrack) {
    let reviewsHTML = "";
    reviewList.forEach(function (review) {
        // A photo if there is one, otherwise the first letter of the name
        let avatar = '<span class="review-avatar">' + review.name.charAt(0) + "</span>";
        if (review.photo) {
            avatar = '<img class="review-avatar" src="IMAGES/' + review.photo + '" alt="" width="56" height="56" loading="lazy">';
        }
        reviewsHTML += `
            <article class="review-card">
                ${starsHTML(review.rating)}
                <p class="review-text">“${review.text}”</p>
                <div class="review-person">
                    ${avatar}
                    <p><strong>${review.name}</strong><span>${review.place || ""}</span></p>
                </div>
            </article>`;
    });
    reviewTrack.innerHTML = reviewsHTML;
    reviewCarousel.hidden = false;
    reviewsEmpty.hidden = true;
    const refreshReviews = setupCarousel(
        reviewTrack,
        document.getElementById("review-prev"),
        document.getElementById("review-next"),
        null
    );
    refreshReviews();
}
/* 7. CUSTOMER REVIEWS Ends Here */


/* =====================================================================
   8. NEARBY FACILITIES
   "Show nearest places from" (index.html part 5): changes every Google
   Maps link in the facility cards to the chosen neighbourhood.
   ===================================================================== */
const nearbyArea = document.getElementById("nearby-area");
if (nearbyArea) {
    nearbyArea.addEventListener("change", function () {
        const place = encodeURIComponent(nearbyArea.value + ", Chennai");
        document.querySelectorAll(".facility-link").forEach(function (link) {
            const search = link.getAttribute("data-search");
            if (search.indexOf("ROUTE:") === 0) {
                // Airport: the route from the neighbourhood (Google Maps shows the distance)
                link.href = "https://www.google.com/maps/dir/?api=1&origin=" + place + "&destination=" + encodeURIComponent(search.slice(6));
            } else {
                // Everything else: the nearest places to the neighbourhood
                link.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(search) + "%20near%20" + place;
            }
        });
    });
}
/* 8. Ends Here */
