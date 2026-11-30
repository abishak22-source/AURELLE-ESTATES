/* =====================================================================
   ABI ESTATES - SHARED JAVASCRIPT (core.js)

   Loaded on every page, after site-config.js and properties-data.js,
   and before the page script (home.js or inner-pages.js).
      1. MENU + FOOTER LINKS from site-config.js
      2. CONTACT DETAILS from site-config.js
      3. PHONE MENU (open / close)
      4. HEADER ON SCROLL + PROGRESS BAR
      5. SCROLL REVEAL
      6. NUMBER COUNTERS
      7. PARALLAX PHOTOS
      8. SMOOTH LINKS TO THE SAME PAGE
      9. HEADLINE WORD REVEAL
     10. PROPERTY CARD (shared by the home page and the inner pages)
     11. CARD SPOTLIGHT (soft light that follows the mouse over cards)
     12. FLASH OFFER (the "🔥 FLASH OFFER" tab + popup on every page)
     13. AI CHAT ASSISTANT (loads JS/chatbot.js on every page)

   Other files use:  window.ABI.watchReveal(element)
                     window.ABI.createPropertyCard(property, isInnerPage)
                     window.ABI.isAffordable(property)   (true for homes under the price limit in site-config.js)
                     window.ABI.prefersLessMotion
   ===================================================================== */
(function () {
    const config = window.SITE_CONFIG;
    const root = document.body.getAttribute("data-root") || "";   // "" on the home page, "../../" in /PAGES
    const currentPage = document.body.getAttribute("data-page") || "home";
    const prefersLessMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;


    /* ---------- 1. MENU + FOOTER LINKS ---------- */
    const navMenu = document.querySelector(".nav-menu");
    if (navMenu && config) {
        let links = "";
        config.navigation.forEach(function (item) {
            let current = "";
            if (item.id === currentPage) {
                current = ' aria-current="page"';
            }
            links += '<a class="nav-link" data-page="' + item.id + '" href="' + root + item.path + '"' + current + ">" + item.label + "</a>";
        });
        links += '<a class="nav-cta" href="' + root + config.menuButton.path + '">' + config.menuButton.label + " <span>↗</span></a>";
        navMenu.innerHTML = links;
    }

    const footerLinks = document.querySelector(".footer-links");
    if (footerLinks && config) {
        let links = "";
        config.footerLinks.forEach(function (id) {
            config.navigation.forEach(function (item) {
                if (item.id === id) {
                    links += '<a class="nav-link" href="' + root + item.path + '">' + item.label + "</a>";
                }
            });
        });
        footerLinks.innerHTML = links;
    }


    /* ---------- 2. CONTACT DETAILS ----------
       <a data-site="email">, <a data-site="phone">, <span data-site="address">,
       <span data-site="hours">, <iframe data-site="map">, <a data-site="directions"> */
    if (config) {
        document.querySelectorAll('[data-site="email"]').forEach(function (element) {
            element.textContent = config.email;
            element.href = "mailto:" + config.email;
        });
        document.querySelectorAll('[data-site="phone"]').forEach(function (element) {
            element.textContent = config.phone;
            element.href = "tel:" + config.phoneLink;
        });
        document.querySelectorAll('[data-site="address"]').forEach(function (element) {
            element.innerHTML = "";
            config.addressLines.forEach(function (line, index) {
                if (index > 0) {
                    element.appendChild(document.createElement("br"));
                }
                element.appendChild(document.createTextNode(line));
            });
        });
        document.querySelectorAll('[data-site="hours"]').forEach(function (element) {
            element.textContent = config.hours;
        });
        const mapPlace = encodeURIComponent(config.mapSearch);
        document.querySelectorAll('[data-site="map"]').forEach(function (frame) {
            frame.src = "https://www.google.com/maps?q=" + mapPlace + "&z=14&output=embed";
        });
        document.querySelectorAll('[data-site="directions"]').forEach(function (link) {
            link.href = "https://www.google.com/maps/dir/?api=1&destination=" + mapPlace;
        });
    }


    /* ---------- 3. PHONE MENU ---------- */
    const menuButton = document.querySelector(".menu-button");
    function closeMenu() {
        navMenu.classList.remove("open");
        menuButton.setAttribute("aria-expanded", "false");
        menuButton.setAttribute("aria-label", "Open navigation");
    }
    if (menuButton && navMenu) {
        menuButton.addEventListener("click", function () {
            if (navMenu.classList.contains("open")) {
                closeMenu();
            } else {
                navMenu.classList.add("open");
                menuButton.setAttribute("aria-expanded", "true");
                menuButton.setAttribute("aria-label", "Close navigation");
            }
        });
        navMenu.addEventListener("click", function (event) {
            if (event.target.closest("a")) {
                closeMenu();
            }
        });
        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape" && navMenu.classList.contains("open")) {
                closeMenu();
                menuButton.focus();
            }
        });
    }


    /* ---------- 4. HEADER ON SCROLL + PROGRESS BAR ---------- */
    const header = document.querySelector(".site-header");
    const progressBar = document.querySelector(".progress-bar");
    const parallaxItems = document.querySelectorAll("[data-parallax]");
    let frameRequested = false;

    function onScroll() {
        frameRequested = false;
        if (header) {
            if (window.scrollY > 40) {
                header.classList.add("scrolled");
            } else {
                header.classList.remove("scrolled");
            }
        }
        if (progressBar) {
            const scrollable = document.documentElement.scrollHeight - window.innerHeight;
            let percent = 0;
            if (scrollable > 0) {
                percent = (window.scrollY / scrollable) * 100;
            }
            progressBar.style.width = percent + "%";
        }
        updateParallax();
    }

    // requestAnimationFrame: update at most once per screen frame (keeps scrolling smooth)
    window.addEventListener("scroll", function () {
        if (!frameRequested) {
            frameRequested = true;
            window.requestAnimationFrame(onScroll);
        }
    }, { passive: true });


    /* ---------- 5. SCROLL REVEAL ----------
       class="reveal" starts invisible (style in base.css); "visible" fades it in.
       The bottom margin reveals items just before they enter the screen. */
    let revealWatcher = null;
    if ("IntersectionObserver" in window && !prefersLessMotion) {
        revealWatcher = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.isIntersecting) {
                    entry.target.classList.add("visible");
                    revealWatcher.unobserve(entry.target);
                }
            });
        }, { threshold: 0.01, rootMargin: "0px 0px 120px 0px" });
    }

    function watchReveal(element) {
        if (revealWatcher) {
            revealWatcher.observe(element);
        } else {
            element.classList.add("visible");
        }
    }

    document.querySelectorAll(".reveal, .reveal-stagger").forEach(watchReveal);


    /* ---------- 6. NUMBER COUNTERS ----------
       <span data-count="9">09</span> counts up from 0 when it comes into view */
    function twoDigits(value) {
        if (value < 10) {
            return "0" + value;
        }
        return String(value);
    }

    function countUp(element) {
        const target = Number(element.getAttribute("data-count"));
        const duration = 1600;
        const start = performance.now();
        function step(now) {
            let progress = (now - start) / duration;
            if (progress > 1) {
                progress = 1;
            }
            const eased = 1 - Math.pow(1 - progress, 3);
            element.textContent = twoDigits(Math.round(target * eased));
            if (progress < 1) {
                window.requestAnimationFrame(step);
            }
        }
        window.requestAnimationFrame(step);
    }

    const counters = document.querySelectorAll("[data-count]");
    if (counters.length > 0 && "IntersectionObserver" in window && !prefersLessMotion) {
        const counterWatcher = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.isIntersecting) {
                    countUp(entry.target);
                    counterWatcher.unobserve(entry.target);
                }
            });
        }, { threshold: 0.6 });
        counters.forEach(function (element) {
            element.textContent = "00";
            counterWatcher.observe(element);
        });
    }


    /* ---------- 7. PARALLAX PHOTOS ----------
       data-parallax="0.08" on an image inside a frame with overflow: hidden.
       The photo moves a little slower than the page; the CSS makes it
       slightly bigger than its frame so no edge ever shows. */
    function updateParallax() {
        if (prefersLessMotion || parallaxItems.length === 0) {
            return;
        }
        const screenHeight = window.innerHeight;
        parallaxItems.forEach(function (item) {
            const box = item.parentElement.getBoundingClientRect();
            if (box.bottom < 0 || box.top > screenHeight) {
                return; // off screen: skip
            }
            let strength = Number(item.getAttribute("data-parallax"));
            if (!strength) {
                strength = 0.08;
            }
            let move = ((box.top + box.height / 2) - screenHeight / 2) * strength * -1;
            const limit = box.height * 0.06;
            if (move > limit) {
                move = limit;
            }
            if (move < -limit) {
                move = -limit;
            }
            item.style.setProperty("--parallax-y", move.toFixed(1) + "px");
        });
    }


    /* ---------- 8. SMOOTH LINKS TO THE SAME PAGE ----------
       Inner pages use <base>, so "#location" would otherwise reload the page. */
    document.addEventListener("click", function (event) {
        const link = event.target.closest('a[href^="#"]');
        if (!link) {
            return;
        }
        const target = document.getElementById(link.getAttribute("href").slice(1));
        if (target) {
            event.preventDefault();
            if (prefersLessMotion) {
                target.scrollIntoView();
            } else {
                target.scrollIntoView({ behavior: "smooth" });
            }
        }
    });


    /* ---------- 9. HEADLINE WORD REVEAL ----------
       Each word of the big headlines is wrapped in <span class="word"><span class="word-inner">.
       effects.css hides the inner span below a mask and slides it up when the headline
       gets "is-revealed" (or, in the hero, when its slide is active).
       Italic words keep their own <em> inside each word, so their colour effect stays. */
    function splitIntoWords(heading) {
        let wordNumber = 0;

        function makeWord(text, styleElement) {
            const outer = document.createElement("span");
            const inner = document.createElement("span");
            outer.className = "word";
            inner.className = "word-inner";
            inner.style.setProperty("--word", wordNumber);
            wordNumber = wordNumber + 1;
            if (styleElement) {
                const styled = styleElement.cloneNode(false); // e.g. an empty <em>
                styled.textContent = text;
                inner.appendChild(styled);
            } else {
                inner.textContent = text;
            }
            outer.appendChild(inner);
            return outer;
        }

        function wordsFrom(text, styleElement) {
            const fragment = document.createDocumentFragment();
            text.split(/(\s+)/).forEach(function (part) {
                if (part === "") {
                    return;
                }
                if (part.trim() === "") {
                    fragment.appendChild(document.createTextNode(" "));
                } else {
                    fragment.appendChild(makeWord(part, styleElement));
                }
            });
            return fragment;
        }

        Array.from(heading.childNodes).forEach(function (node) {
            if (node.nodeType === Node.TEXT_NODE) {
                heading.replaceChild(wordsFrom(node.textContent, null), node);
            } else if (node.nodeType === Node.ELEMENT_NODE && node.tagName !== "BR" && node.children.length === 0) {
                heading.replaceChild(wordsFrom(node.textContent, node), node);
            }
        });
    }

    if (!prefersLessMotion) {
        const headlines = document.querySelectorAll(".section-title, .page-hero h1, .hero-panel h1, .hero-panel h2");
        headlines.forEach(splitIntoWords);

        if ("IntersectionObserver" in window) {
            const headlineWatcher = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("is-revealed");
                        headlineWatcher.unobserve(entry.target);
                    }
                });
            }, { threshold: 0.2 });
            headlines.forEach(function (headline) {
                headlineWatcher.observe(headline);
            });
        } else {
            headlines.forEach(function (headline) {
                headline.classList.add("is-revealed");
            });
        }
    }


    /* ---------- 10. PROPERTY CARD ----------
       Builds the HTML for one home card from one entry in properties-data.js.
       Used by home.js (isInnerPage = false) and inner-pages.js (isInnerPage = true).
       Clicking the photo or the name opens the home's details page (PAGES/property).
       To change what a card shows, edit the HTML below. */
    // Price text -> number in crore: "₹8.4 Cr" -> 8.4, "₹38 L" -> 0.38 (1 crore = 100 lakh)
    function priceInCrore(priceText) {
        const number = parseFloat(String(priceText).replace(/[^0-9.]/g, ""));
        if (isNaN(number)) {
            return 0;
        }
        if (String(priceText).indexOf("L") !== -1 && String(priceText).indexOf("Cr") === -1) {
            return number / 100;
        }
        return number;
    }

    // true when the home costs no more than affordableLimitCr in site-config.js
    function isAffordable(property) {
        let limit = 2;
        if (config && config.affordableLimitCr) {
            limit = config.affordableLimitCr;
        }
        const price = priceInCrore(property.price);
        return price > 0 && price <= limit;
    }

    // The small "Nearby" chips on a card (types with onCard: true in nearby-data.js).
    // Each chip opens Google Maps with the nearest places, so no distance is made up.
    function nearbyChips(property) {
        if (!window.NEARBY || !window.nearbyMapLink) {
            return "";   // nearby-data.js is not loaded on this page
        }
        let chips = "";
        window.NEARBY.types.forEach(function (type) {
            if (type.onCard) {
                chips += '<a class="nearby-chip" href="' + window.nearbyMapLink(type, property.location) +
                    '" target="_blank" rel="noopener" title="' + type.label + ' near ' + property.location + ' (opens Google Maps)">' +
                    '<span class="icon icon-' + type.icon + '" aria-hidden="true"></span>' + type.short + "</a>";
            }
        });
        return '<div class="property-nearby"><span class="property-nearby-label">Nearby</span>' + chips + "</div>";
    }

    function createPropertyCard(property, isInnerPage) {
        let cardClass = "property-card reveal";
        let headingClass = "";
        if (isInnerPage) {
            cardClass = "property-card page-property-card";
            headingClass = ' class="page-property-heading"';
        }

        // Status badge on the photo: "Ready to move", "Under construction" or "Ready to register".
        // Under construction homes get a different colour (property-status-building in premium.css).
        let statusBadge = "";
        if (property.status) {
            let statusClass = "property-status";
            if (property.status === "Under construction") {
                statusClass = "property-status property-status-building";
            }
            statusBadge = '<span class="' + statusClass + '">' + property.status + "</span>";
        }

        // Green "Under ₹2 Cr" badge for affordable homes (the limit is in site-config.js)
        let affordableBadge = "";
        if (isAffordable(property)) {
            let limit = 2;
            if (config && config.affordableLimitCr) {
                limit = config.affordableLimitCr;
            }
            affordableBadge = '<span class="property-affordable">Under ₹' + limit + " Cr</span>";
            cardClass += " is-affordable";
        }

        // Details row under the price. A plot has no bedrooms or bathrooms,
        // so it shows "Residential plot" and the plot size instead.
        let detailsRow = "";
        if (property.type === "plot") {
            detailsRow =
                '<span><span class="icon icon-pin" aria-hidden="true"></span>Residential plot</span>' +
                '<span><span class="icon icon-area" aria-hidden="true"></span>' + property.size + "</span>";
        } else {
            detailsRow =
                '<span><span class="icon icon-bed" aria-hidden="true"></span>' + property.bedrooms + " bedrooms</span>" +
                '<span><span class="icon icon-bath" aria-hidden="true"></span>' + property.bathrooms + " bathrooms</span>" +
                '<span><span class="icon icon-area" aria-hidden="true"></span>' + property.size + "</span>";
        }
        const enquiryLink = root + "PAGES/contact/?property=" + encodeURIComponent(property.name) + "#enquiry";
        const detailLink = root + "PAGES/property/?slug=" + encodeURIComponent(property.slug);
        const fullDetails = isInnerPage ? `
                <details class="property-more-details">
                    <summary>View full property details</summary>
                    <p>${property.description || property.imageText || "Contact us for more information about this home."}</p>
                    ${Array.isArray(property.highlights) && property.highlights.length
                        ? `<ul>${property.highlights.map(function (item) { return `<li>${item}</li>`; }).join("")}</ul>`
                        : ""}
                    <a class="property-enquiry-link" href="${enquiryLink}">Ask about this home <span aria-hidden="true">↗</span></a>
                </details>` : "";

        return `
        <article class="${cardClass}">
            <a class="property-image-wrap" href="${detailLink}" aria-label="View details for ${property.name}">
                <img class="property-image" src="${property.image}" alt="${property.imageText}" width="800" height="533" loading="lazy" decoding="async">
                <span class="property-tag">${property.tag}</span>
                ${affordableBadge}
                ${statusBadge}
                <span class="property-number">${property.number}</span>
            </a>
            <div class="property-info">
                <div${headingClass}>
                    <h3><a class="property-title-link" href="${detailLink}">${property.name}</a></h3>
                    <p class="property-location">${property.location} · ${property.typeLabel}</p>
                </div>
                <p class="property-price">${property.price}</p>
                ${nearbyChips(property)}
                <div class="property-details">
                    ${detailsRow}
                </div>
                ${fullDetails}
            </div>
        </article>`;
    }


    /* ---------- 11. CARD SPOTLIGHT ----------
       A soft gold light follows the mouse over the cards (premium.css, part 13).
       How it works: we save the mouse position inside the card in two CSS
       variables, --spot-x and --spot-y, and the CSS draws a glow at that spot.
       Only on screens with a mouse, and not for visitors who prefer less motion.
       To add the glow to other cards, add their class to cardSelector. */
    const cardSelector = ".property-card, .journal-card, .principle, .page-feature-card, .page-step-grid article, .principle-cards article";
    const hasMouse = window.matchMedia("(pointer: fine)").matches;

    if (hasMouse && !prefersLessMotion) {
        document.addEventListener("pointermove", function (event) {
            const card = event.target.closest(cardSelector);
            if (!card) {
                return; // the mouse is not over a card
            }
            const box = card.getBoundingClientRect();
            card.style.setProperty("--spot-x", (event.clientX - box.left) + "px");
            card.style.setProperty("--spot-y", (event.clientY - box.top) + "px");
        }, { passive: true });
    }


    /* ---------- 12. FLASH OFFER (every page) ----------
       The "🔥 FLASH OFFER" tab on the right edge and the popup it opens.
       Because core.js runs on every page, the tab is written only once, here.
       - The offer text is in JS/site-config.js (flashOffer).
       - The home's name, place, photo and normal price come from properties-data.js.
       - The look is in CSS/premium.css (part 18), the movement in CSS/animations.css.
       - "Get This Deal" opens the real enquiry form on the Contact page with the
         message already filled in (enquiry.js reads "?property=..." from the address). */
    const flashOffer = config ? config.flashOffer : null;
    let flashHome = null;
    if (flashOffer && flashOffer.show && window.propertyListings) {
        window.propertyListings.forEach(function (home) {
            if (home.slug === flashOffer.propertySlug) {
                flashHome = home;
            }
        });
    }

    // Work out how many days are left (the offer ends at midnight of "endsOn")
    let flashDaysLeft = 0;
    let flashEndText = "";
    if (flashHome) {
        const endDate = new Date(flashOffer.endsOn + "T23:59:59");
        flashDaysLeft = Math.ceil((endDate.getTime() - Date.now()) / 86400000);
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        flashEndText = endDate.getDate() + " " + months[endDate.getMonth()] + " " + endDate.getFullYear();
    }

    // Only build the offer if the home exists and the offer has not ended
    if (flashHome && flashDaysLeft > 0) {
        let countdownText = "Ends in " + flashDaysLeft + " days";
        if (flashDaysLeft === 1) {
            countdownText = "Last day";
        }

        let perksList = "";
        flashOffer.perks.forEach(function (perk) {
            perksList += "<li>" + perk + "</li>";
        });

        // "Get This Deal" = the Contact page enquiry form, with this message filled in
        const dealName = flashHome.name + " (Flash Offer at " + flashOffer.offerPrice + ")";
        const dealLink = root + "PAGES/contact/?property=" + encodeURIComponent(dealName) + "#enquiry";
        const homeLink = root + "PAGES/property/?slug=" + encodeURIComponent(flashHome.slug);

        // The floating tab
        const flashTab = document.createElement("button");
        flashTab.className = "flash-offer-tab";
        flashTab.type = "button";
        flashTab.setAttribute("aria-haspopup", "dialog");
        flashTab.setAttribute("aria-controls", "flash-offer");
        flashTab.innerHTML =
            '<span class="flash-offer-tab-fire" aria-hidden="true">🔥</span>' +
            '<span class="flash-offer-tab-text"><span class="flash-offer-tab-word">FLASH </span>OFFER</span>';

        // The popup (hidden until the tab is clicked)
        const flashPopup = document.createElement("div");
        flashPopup.className = "flash-offer";
        flashPopup.id = "flash-offer";
        flashPopup.innerHTML =
            '<div class="flash-offer-dialog" role="dialog" aria-modal="true" aria-labelledby="flash-offer-title">' +
                '<button class="flash-offer-close" type="button" aria-label="Close the flash offer"><span aria-hidden="true">&times;</span></button>' +
                '<div class="flash-offer-scroll">' +
                    '<div class="flash-offer-media">' +
                        '<img src="' + flashHome.image + '" alt="' + flashHome.imageText + '" width="800" height="533" decoding="async">' +
                        '<span class="flash-offer-ribbon"><span aria-hidden="true">🔥</span> Flash offer</span>' +
                        '<span class="flash-offer-badge"><small>Save</small><strong>' + flashOffer.saving + '</strong></span>' +
                    '</div>' +
                    '<div class="flash-offer-body">' +
                        '<p class="flash-offer-eyebrow">Exclusive offer <span class="flash-offer-countdown">' + countdownText + '</span></p>' +
                        '<h2 class="flash-offer-title" id="flash-offer-title">' + flashHome.name + '</h2>' +
                        '<p class="flash-offer-location"><span class="icon icon-pin" aria-hidden="true"></span>' + flashHome.location + ', Chennai &middot; ' + flashHome.typeLabel + '</p>' +
                        '<p class="flash-offer-headline">' + flashOffer.headline + '</p>' +
                        '<div class="flash-offer-prices">' +
                            '<s class="flash-offer-old-price"><span class="flash-offer-hidden-text">Was </span>' + flashHome.price + '</s>' +
                            '<strong class="flash-offer-new-price">' + flashOffer.offerPrice + '</strong>' +
                            '<span class="flash-offer-price-note">offer price*</span>' +
                        '</div>' +
                        '<p class="flash-offer-facts">' + flashHome.bedrooms + ' BHK &middot; ' + flashHome.size + ' &middot; ' + flashHome.status + '</p>' +
                        '<ul class="flash-offer-perks">' + perksList + '</ul>' +
                        '<div class="flash-offer-actions">' +
                            '<a class="flash-offer-cta" href="' + dealLink + '">Get This Deal <span aria-hidden="true">↗</span></a>' +
                            '<a class="flash-offer-more" href="' + homeLink + '">View the residence</a>' +
                        '</div>' +
                        '<p class="flash-offer-note">*Valid until ' + flashEndText + '. ' + flashOffer.note + '</p>' +
                    '</div>' +
                '</div>' +
            '</div>';

        document.body.appendChild(flashTab);
        document.body.appendChild(flashPopup);

        const flashClose = flashPopup.querySelector(".flash-offer-close");

        // Make the rest of the page unclickable (and skipped by Tab) while the popup is open
        function setPageBehindFlashOffer(isBlocked) {
            const pageParts = document.body.children;
            for (let i = 0; i < pageParts.length; i++) {
                if (pageParts[i] !== flashPopup) {
                    if (isBlocked) {
                        pageParts[i].setAttribute("inert", "");
                    } else {
                        pageParts[i].removeAttribute("inert");
                    }
                }
            }
        }

        function openFlashOffer() {
            // Stop the page from scrolling, and stop it jumping sideways when the scroll bar hides
            const scrollBarWidth = window.innerWidth - document.documentElement.clientWidth;
            if (scrollBarWidth > 0) {
                document.body.style.paddingRight = scrollBarWidth + "px";
            }
            document.documentElement.classList.add("flash-offer-locked");
            flashPopup.classList.add("is-open");
            flashTab.setAttribute("aria-expanded", "true");
            setPageBehindFlashOffer(true);
            window.setTimeout(function () {
                flashClose.focus({ preventScroll: true });
            }, 60);
        }

        function closeFlashOffer() {
            if (!flashPopup.classList.contains("is-open")) {
                return;   // already closed
            }
            flashPopup.classList.remove("is-open");
            flashTab.setAttribute("aria-expanded", "false");
            setPageBehindFlashOffer(false);
            document.documentElement.classList.remove("flash-offer-locked");
            document.body.style.paddingRight = "";
            flashTab.focus({ preventScroll: true });   // back to the tab
        }

        flashTab.setAttribute("aria-expanded", "false");
        flashTab.addEventListener("click", openFlashOffer);
        flashClose.addEventListener("click", closeFlashOffer);

        // A click on the dark overlay (outside the window) closes it
        flashPopup.addEventListener("click", function (event) {
            if (event.target === flashPopup) {
                closeFlashOffer();
            }
        });

        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape") {
                closeFlashOffer();
            }
        });

        // Phones: hide the small offer button while the visitor is typing in a form,
        // so it never sits on top of a field or the keyboard
        document.addEventListener("focusin", function (event) {
            if (event.target.matches("input, select, textarea")) {
                document.body.classList.add("is-typing");
            }
        });
        document.addEventListener("focusout", function () {
            document.body.classList.remove("is-typing");
        });
    }


    /* ---------- 13. AI CHAT ASSISTANT (every page) ----------
       Loads JS/chatbot.js, which adds the chat button (bottom-right) and window.
       It is loaded from here so that no HTML page needs its own <script> line. */
    const chatScript = document.createElement("script");
    chatScript.src = root + "JS/chatbot.js";
    document.body.appendChild(chatScript);


    onScroll();
    window.ABI = {
        watchReveal: watchReveal,
        createPropertyCard: createPropertyCard,
        isAffordable: isAffordable,
        prefersLessMotion: prefersLessMotion
    };
})();
