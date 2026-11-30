/* Loads a single home's full record and fills the dedicated details page. */
(function () {
    const slug = new URLSearchParams(window.location.search).get("slug");
    const content = document.querySelector("[data-property-content]");
    const missing = document.querySelector("[data-property-missing]");
    const status = document.querySelector("[data-property-status]");
    const siteRoot = document.body.getAttribute("data-root") || "";
    const apiBase = (window.SITE_CONFIG && window.SITE_CONFIG.apiBaseUrl) || window.location.origin;

    /* ---------- BACK LINK ----------
       document.referrer is the address of the page the visitor came from.
       If it was Find a home, it still holds their filters
       (e.g. PAGES/search?area=adyar&type=villa), so "Back" returns to the
       exact same results. Edit the link texts below if you like. */
    const backLink = document.querySelector("[data-property-back]");
    const cameFrom = document.referrer;
    const cameFromThisSite = cameFrom.indexOf(window.location.origin) === 0;

    if (backLink && cameFromThisSite) {
        const cameFromPath = new URL(cameFrom).pathname;
        if (cameFromPath.indexOf("/PAGES/search") !== -1) {
            backLink.href = cameFrom;
            backLink.textContent = "← Back to search results";
        } else if (cameFromPath.indexOf("/PAGES/properties") !== -1) {
            backLink.href = cameFrom;
            backLink.textContent = "← Back to all properties";
        } else if (cameFromPath === "/" || cameFromPath.endsWith("/index.html")) {
            backLink.href = siteRoot + "#properties";
            backLink.textContent = "← Back to the collection";
        }
    }
    /* ---------- BACK LINK Ends Here ---------- */

    // Bedrooms and bathrooms text. A plot has 0, so we say "Not applicable".
    function roomText(count, word) {
        if (!count) {
            return "Not applicable";
        }
        return count + " " + word;
    }

    function showMissing() {
        content.hidden = true;
        missing.hidden = false;
    }

    function setText(selector, value) {
        const element = document.querySelector(selector);
        element.textContent = value || "Details available on request";
    }

    /* ---------- WHAT'S NEARBY ----------
       One box per facility type in JS/nearby-data.js (parks, schools, hospitals,
       airport, rail, bus, IT parks...). Each box shows:
       - the well-known places listed for this neighbourhood (if any),
       - a Google Maps link with the nearest places and their real distances.
       Types with featured: true get a gold border (parks, hospitals, transport, IT). */
    function renderNearby(property) {
        const grid = document.querySelector("[data-property-nearby]");
        if (!grid || !window.NEARBY) {
            return;
        }
        const areaPlaces = window.NEARBY.places[property.area] || {};
        let boxes = "";

        window.NEARBY.types.forEach(function (type) {
            // Known places for this type, e.g. ["Kotturpuram Tree Park"]
            let placeList = "";
            const names = areaPlaces[type.key] || [];
            if (names.length > 0) {
                placeList = "<ul>";
                names.forEach(function (name) {
                    placeList += "<li>" + name + "</li>";
                });
                placeList += "</ul>";
            }

            // Airport: "Route & distance". Everything else: "Nearest on map".
            let linkText = "Nearest on map";
            if (type.route) {
                linkText = "Route & distance";
                placeList = "<ul><li>" + type.route + "</li></ul>";
            }

            let boxClass = "nearby-item";
            if (type.featured) {
                boxClass = "nearby-item is-featured";
            }

            boxes += '<div class="' + boxClass + '">' +
                '<span class="nearby-icon"><span class="icon icon-' + type.icon + '" aria-hidden="true"></span></span>' +
                "<div><h3>" + type.label + "</h3>" + placeList +
                '<a href="' + window.nearbyMapLink(type, property.location) + '" target="_blank" rel="noopener">' + linkText + ' <span aria-hidden="true">↗</span></a></div>' +
                "</div>";
        });
        grid.innerHTML = boxes;
    }
    /* ---------- WHAT'S NEARBY Ends Here ---------- */

    /* ---------- SIMILAR HOMES ----------
       Up to 3 other homes: first the same neighbourhood, then the same type
       of home. The cards come from createPropertyCard in core.js.
       Change 3 below to show more or fewer homes. */
    function renderSimilar(property) {
        const wrap = document.querySelector("[data-similar-wrap]");
        const grid = document.querySelector("[data-similar-grid]");
        const allHomes = window.propertyListings || [];
        if (!wrap || !grid || !window.ABI) {
            return;
        }

        const similar = [];
        // 1. Same neighbourhood
        allHomes.forEach(function (home) {
            if (similar.length < 3 && home.slug !== property.slug && home.area === property.area) {
                similar.push(home);
            }
        });
        // 2. Same type of home, if we still need more
        allHomes.forEach(function (home) {
            if (similar.length < 3 && home.slug !== property.slug && home.type === property.type && similar.indexOf(home) === -1) {
                similar.push(home);
            }
        });

        if (similar.length === 0) {
            return;   // nothing to suggest: keep the section hidden
        }
        let cardsHTML = "";
        similar.forEach(function (home) {
            cardsHTML += window.ABI.createPropertyCard(home, true);
        });
        grid.innerHTML = cardsHTML;
        wrap.hidden = false;
    }
    /* ---------- SIMILAR HOMES Ends Here ---------- */

    function renderProperty(property, fromBackend) {
        if (!property) {
            showMissing();
            return;
        }

        const name = property.name || "Chennai residence";
        document.title = name + " | ABI Estates";
        document.querySelector("#property-name").textContent = name;
        setText("[data-property-kicker]", (property.typeLabel || "HOME") + " · " + (property.location || "CHENNAI"));
        setText("[data-property-location]", property.location + " · Chennai");
        setText("[data-property-price]", property.price);
        setText("[data-property-description]", property.description || property.imageText);
        setText("[data-property-type]", property.typeLabel);
        setText("[data-property-bedrooms]", roomText(property.bedrooms, "bedrooms"));
        setText("[data-property-bathrooms]", roomText(property.bathrooms, "bathrooms"));
        setText("[data-property-size]", property.size);
        setText("[data-property-area]", property.location);

        // Status, e.g. "Ready to move" or "Under construction · Possession Dec 2027"
        let availability = property.status;
        if (property.possession) {
            availability = property.status + " · Possession " + property.possession;
        }
        setText("[data-property-availability]", availability);
        setText("[data-property-tag]", property.tag);
        setText("[data-property-image-caption]", property.imageText);

        const image = document.querySelector("[data-property-image]");
        image.src = fromBackend ? siteRoot + "IMAGES/" + property.image : property.image;
        image.alt = property.imageText || name;

        const highlights = document.querySelector("[data-property-highlights]");
        highlights.replaceChildren();
        (Array.isArray(property.highlights) ? property.highlights : []).forEach(function (highlight) {
            const item = document.createElement("li");
            item.textContent = highlight;
            highlights.appendChild(item);
        });

        renderNearby(property);
        renderSimilar(property);

        document.querySelector("[data-property-enquiry]").href =
            siteRoot + "PAGES/contact/?property=" + encodeURIComponent(name) + "#enquiry";
        content.hidden = false;
        missing.hidden = true;
        if (!fromBackend && status) {
            status.textContent = "Showing sample catalog details. Start the backend to load this home from the API.";
        }
    }

    if (!slug) {
        showMissing();
        return;
    }

    fetch(apiBase.replace(/\/$/, "") + "/api/properties/" + encodeURIComponent(slug))
        .then(function (response) {
            if (!response.ok) throw new Error("This home is unavailable.");
            return response.json();
        })
        .then(function (result) {
            if (!result.ok || !result.property) throw new Error("This home is unavailable.");
            renderProperty(result.property, true);
        })
        .catch(function () {
            const sample = (window.propertyListings || []).find(function (property) {
                return property.slug === slug;
            });
            renderProperty(sample, false);
        });
})();
