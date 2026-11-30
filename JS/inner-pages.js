/* =====================================================================
   ABI ESTATES - INNER PAGES JAVASCRIPT (inner-pages.js)
   Used by the pages inside PAGES/.
      1. CLEAN PAGE ADDRESS - removes the "/" at the end of the address
      2. PROPERTY GRID      - draws the home cards (Find a home + Properties),
                              12 at a time with a "Show more homes" button
      3. SEARCH FORM        - Find a home filters: location, type, bedrooms

   HOW THE SEARCH WORKS
   - The home page search sends the visitor here with the choices in the
     address, e.g. PAGES/search/?area=adyar&type=villa&bedrooms=4
   - We read those choices, put them into the form, and show ONLY the
     matching homes. The matching rule is homeMatchesFilters() in
     properties-data.js (the backend uses the same rule).
   - Then we ask the backend (GET /api/properties) for the same search.
     If the backend is switched off, the correct results are already on
     screen, so nothing else changes.
   ===================================================================== */
(function () {

    /* ---------- 1. CLEAN PAGE ADDRESS ---------- */
    if (window.location.pathname.length > 1 && window.location.pathname.endsWith("/")) {
        const cleanPath = window.location.pathname.slice(0, -1) + window.location.search + window.location.hash;
        window.history.replaceState(null, "", cleanPath);
    }
    /* ---------- 1. CLEAN PAGE ADDRESS Ends Here ---------- */


    /* ---------- 2. PROPERTY GRID ---------- */
    const grid = document.querySelector("[data-property-grid]");
    if (!grid) {
        return; // this page has no home cards, so stop here
    }

    const listings = window.propertyListings || [];                       // from properties-data.js
    const status = document.querySelector("[data-search-status]");        // "2 homes match ..." text
    const filterForm = document.querySelector("[data-home-filter]");      // only on Find a home
    const clearButton = document.querySelector("[data-clear-filters]");   // "Clear filters" button
    const siteRoot = document.body.getAttribute("data-root") || "";
    const apiBase = (window.SITE_CONFIG && window.SITE_CONFIG.apiBaseUrl) || window.location.origin;

    const showMoreButton = document.querySelector("[data-show-more]");    // "Show more homes" button
    const showingCount = document.querySelector("[data-showing-count]");  // "Showing 12 of 128 homes"

    const homesPerPage = 12;      // how many cards to show at first and on each "Show more" click. Change it if you like.
    let latestSearchNumber = 0;   // stops an old, slow backend answer from replacing a newer search
    let shownSlugs = "";          // the homes in the current results, e.g. "the-banyan-house-adyar,the-verandah-nungambakkam"
    let currentHomes = [];        // every home in the current results
    let currentImagesNeedFolder = false;
    let shownCount = 0;           // how many of currentHomes are on screen

    // Write the total number of homes into any element with data-home-count
    // (the "128 RESIDENCES" labels on the Properties page)
    document.querySelectorAll("[data-home-count]").forEach(function (element) {
        element.textContent = listings.length;
    });

    // Read the three choices from the form. "" means "any".
    function readFilters() {
        if (!filterForm) {
            return { area: "", type: "", bedrooms: "" };
        }
        return {
            area: filterForm.elements.area.value,
            type: filterForm.elements.type.value,
            bedrooms: filterForm.elements.bedrooms.value
        };
    }

    // true when the visitor chose at least one filter
    function hasFilters(filters) {
        if (filters.area !== "" || filters.type !== "" || filters.bedrooms !== "") {
            return true;
        }
        return false;
    }

    // The visible text of a chosen option, e.g. "Adyar" or "4 BHK"
    function chosenLabel(fieldName) {
        const select = filterForm.elements[fieldName];
        return select.options[select.selectedIndex].text;
    }

    // Turn the choices into a short summary, e.g. "Adyar · Villa · 4 BHK"
    function describeFilters(filters) {
        const parts = [];
        if (filters.area) {
            parts.push(chosenLabel("area"));
        }
        if (filters.type) {
            parts.push(chosenLabel("type"));
        }
        if (filters.bedrooms) {
            parts.push(chosenLabel("bedrooms"));
        }
        return parts.join(" · ");
    }

    // Find the matching homes in the local list (instant, no backend needed)
    function findLocalMatches(filters) {
        return listings.filter(function (home) {
            return window.homeMatchesFilters(home, filters);
        });
    }

    // Join the slugs of a list of homes, so two lists are easy to compare
    function slugsOf(homes) {
        return homes.map(function (home) {
            return home.slug;
        }).join(",");
    }

    // Draw the cards for a list of homes.
    // imagesNeedFolder is true for homes from the backend: their image is
    // only a file name, so we add the IMAGES folder in front of it.
    function drawHomes(homes, filters, imagesNeedFolder) {
        shownSlugs = slugsOf(homes);
        currentHomes = homes;
        currentImagesNeedFolder = imagesNeedFolder;
        shownCount = 0;

        // Nothing matches: show a friendly message instead of cards
        // (edit the text below to change the message)
        if (homes.length === 0) {
            updateShowMore();
            grid.innerHTML =
                '<div class="property-empty">' +
                    '<p class="eyebrow">NO EXACT MATCH</p>' +
                    "<h3>No homes match your search yet.</h3>" +
                    "<p>We couldn’t find a home for <strong>" + describeFilters(filters) + "</strong> right now. " +
                    "Try another location, property type or number of bedrooms, or tell us what you are looking for.</p>" +
                    '<div class="property-empty-actions">' +
                        '<button class="button button-dark" type="button" data-empty-clear>Show all homes <span>↗</span></button>' +
                        '<a class="text-link" href="' + siteRoot + 'PAGES/contact/#enquiry">Tell us what you need</a>' +
                    "</div>" +
                "</div>";
            return;
        }

        // Show the first group of cards (12)
        shownCount = Math.min(homesPerPage, homes.length);
        grid.innerHTML = buildCards(homes.slice(0, shownCount));
        grid.querySelectorAll(".reveal").forEach(window.ABI.watchReveal);
        updateShowMore();
    }

    // Build the HTML for a list of cards (createPropertyCard is in core.js)
    function buildCards(homes) {
        let cardsHTML = "";
        homes.forEach(function (home) {
            let cardHome = home;
            if (currentImagesNeedFolder) {
                cardHome = Object.assign({}, home);   // a copy, so the original stays unchanged
                cardHome.image = siteRoot + "IMAGES/" + home.image;
            }
            cardsHTML += window.ABI.createPropertyCard(cardHome, true);
        });
        return cardsHTML;
    }

    // "Show more homes": add the next group of cards under the ones already showing
    function showMoreHomes() {
        const firstNewCard = shownCount;
        shownCount = Math.min(shownCount + homesPerPage, currentHomes.length);
        grid.insertAdjacentHTML("beforeend", buildCards(currentHomes.slice(firstNewCard, shownCount)));

        // Move keyboard focus to the first new card's name, so keyboard users continue from there
        const newCards = grid.querySelectorAll(".page-property-card");
        if (newCards[firstNewCard]) {
            newCards[firstNewCard].querySelector(".property-title-link").focus({ preventScroll: true });
        }
        updateShowMore();
    }

    // Update "Showing 12 of 128 homes" and hide the button when every home is showing
    function updateShowMore() {
        if (showingCount) {
            if (currentHomes.length === 0) {
                showingCount.textContent = "";
            } else {
                showingCount.textContent = "Showing " + shownCount + " of " + currentHomes.length + " homes";
            }
        }
        if (showMoreButton) {
            if (shownCount < currentHomes.length) {
                showMoreButton.hidden = false;
            } else {
                showMoreButton.hidden = true;
            }
        }
    }

    if (showMoreButton) {
        showMoreButton.addEventListener("click", showMoreHomes);
    }

    // Update the "2 homes match ..." line and show or hide "Clear filters"
    function updateStatus(count, filters) {
        if (clearButton) {
            if (hasFilters(filters)) {
                clearButton.hidden = false;
            } else {
                clearButton.hidden = true;
            }
        }
        if (!status) {
            return;
        }

        if (!hasFilters(filters)) {
            status.textContent = "Showing all " + count + " homes.";
        } else if (count === 0) {
            status.textContent = "No homes match " + describeFilters(filters) + ".";
        } else if (count === 1) {
            status.textContent = "1 home matches " + describeFilters(filters) + ".";
        } else {
            status.textContent = count + " homes match " + describeFilters(filters) + ".";
        }
    }

    // Scroll down to the results and give the cards a short gold glow
    function showSearchResults() {
        const target = document.querySelector(".property-search-bar") || grid;
        if (window.ABI.prefersLessMotion) {
            target.scrollIntoView({ block: "start" });
        } else {
            target.scrollIntoView({ behavior: "smooth", block: "start" });
        }

        grid.querySelectorAll(".page-property-card").forEach(function (card, index) {
            card.classList.remove("search-result-highlight");
            // each card glows a little later than the one before (100ms, max 600ms)
            card.style.setProperty("--search-highlight-delay", Math.min(index * 100, 600) + "ms");
            void card.offsetWidth;   // restarts the CSS animation
            card.classList.add("search-result-highlight");
        });
    }

    // Show the results for a search, then check them with the backend
    function runSearch(filters, scrollToResults) {
        // Step 1: show the matches from the local list straight away
        const localMatches = findLocalMatches(filters);
        drawHomes(localMatches, filters, false);
        updateStatus(localMatches.length, filters);
        if (scrollToResults) {
            showSearchResults();
        }

        // Step 2: ask the backend for the same search
        latestSearchNumber = latestSearchNumber + 1;
        const thisSearchNumber = latestSearchNumber;
        const query = new URLSearchParams(filters).toString();

        fetch(apiBase.replace(/\/$/, "") + "/api/properties?" + query)
            .then(function (response) {
                if (!response.ok) {
                    throw new Error("Property search is unavailable.");
                }
                return response.json();
            })
            .then(function (result) {
                if (thisSearchNumber !== latestSearchNumber) {
                    return; // the visitor already started a newer search
                }
                if (!result.ok || !Array.isArray(result.properties)) {
                    throw new Error("The property search returned an invalid response.");
                }
                // Only redraw when the backend found different homes
                if (slugsOf(result.properties) !== shownSlugs) {
                    drawHomes(result.properties, filters, true);
                    updateStatus(result.properties.length, filters);
                }
            })
            .catch(function () {
                // Backend switched off or unreachable: the local results
                // from step 1 are already correct, so we keep them.
            });
    }
    /* ---------- 2. PROPERTY GRID Ends Here ---------- */


    /* ---------- 3. SEARCH FORM ---------- */

    // Properties page (no search form): show every home and stop here
    if (!filterForm) {
        runSearch(readFilters(), false);
        return;
    }

    // Put the choices from the address (?area=...&type=...&bedrooms=...)
    // into the form. Unknown values are ignored, so the field stays on "Any".
    const addressFilters = new URLSearchParams(window.location.search);
    ["area", "type", "bedrooms"].forEach(function (fieldName) {
        const value = addressFilters.get(fieldName) || "";
        const select = filterForm.elements[fieldName];
        const optionExists = Array.from(select.options).some(function (option) {
            return option.value === value;
        });
        if (optionExists) {
            select.value = value;
        }
    });

    // Save the choices in the address, so the page can be shared or reloaded
    // and "Back to search results" on a home's page returns to them
    function updateAddress(filters) {
        const query = new URLSearchParams();
        if (filters.area) {
            query.set("area", filters.area);
        }
        if (filters.type) {
            query.set("type", filters.type);
        }
        if (filters.bedrooms) {
            query.set("bedrooms", filters.bedrooms);
        }
        let newAddress = window.location.pathname;
        if (query.toString()) {
            newAddress = newAddress + "?" + query.toString();
        }
        window.history.replaceState(null, "", newAddress);
    }

    // Reset every filter to "Any" and show all homes again
    function clearFilters() {
        filterForm.reset();
        const filters = readFilters();
        updateAddress(filters);
        runSearch(filters, false);
    }

    // First search when the page opens. If the visitor arrived with
    // filters (e.g. from the home page search), scroll to the results.
    const firstFilters = readFilters();
    updateAddress(firstFilters);   // removes any unknown values from the address
    runSearch(firstFilters, hasFilters(firstFilters));

    // "Show homes" button
    filterForm.addEventListener("submit", function (event) {
        event.preventDefault();   // stay on this page instead of reloading it
        const filters = readFilters();
        updateAddress(filters);
        runSearch(filters, true);
    });

    // "Clear filters" button under the form
    if (clearButton) {
        clearButton.addEventListener("click", clearFilters);
    }

    // "Show all homes" button inside the "no match" message
    // (that button is created later by drawHomes, so we listen on the grid)
    grid.addEventListener("click", function (event) {
        if (event.target.closest("[data-empty-clear]")) {
            clearFilters();
        }
    });
    /* ---------- 3. SEARCH FORM Ends Here ---------- */
})();
