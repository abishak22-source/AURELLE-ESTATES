/* =====================================================================
   ADMIN: WEBSITE SETTINGS (backend/services/admin/settings.admin.js)

   Everything in the "Website content" part of the admin panel is saved
   as one row per group in the site_settings table:
      contact     email, phone, address, opening hours, map
      brand       company name, logo, favicon, footer text
      social      social media links
      navigation  main menu, menu button, footer links
      offers      flash offer, launch offer, "Under ₹2 Cr" limit
      content     page text and images (key -> value, see JS/core.js part 0)
      chatbot     welcome message, extra instructions, knowledge, fallback
   A group that was never saved shows the value from JS/site-config.js.
   ===================================================================== */
const validate = require("../../utils/validate.js");
const AppError = require("../../utils/app-error.js");
const contentStore = require("../content-store.service.js");
const knowledge = require("../knowledge.service.js");
const { db, failed, afterChange } = require("./common.js");

const SOCIAL_NETWORKS = ["facebook", "instagram", "linkedin", "youtube", "x", "whatsapp"];

function httpsLink(value, label) {
    const clean = validate.link(value, label, false);
    if (clean && clean.indexOf("https://") !== 0) {
        validate.fail(label, "must start with https://");
    }
    return clean;
}

function date(value, label) {
    const clean = validate.text(value, label, 10, false);
    if (clean && !/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
        validate.fail(label, "use the date picker (year-month-day).");
    }
    return clean;
}

const GROUPS = {
    contact: function (input) {
        const email = validate.text(input.email, "Email", 120, true);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
            validate.fail("Email", "please enter a valid email address.");
        }
        const phoneLink = validate.text(input.phoneLink, "Phone for tap-to-call", 20, false);
        if (phoneLink && !/^\+?[0-9]{5,18}$/.test(phoneLink)) {
            validate.fail("Phone for tap-to-call", "digits only, with an optional + in front (e.g. +914412345678).");
        }
        return {
            email: email,
            phone: validate.text(input.phone, "Phone", 40, false),
            phoneLink: phoneLink,
            addressLines: validate.textList(input.addressLines, "Address", 4, 120),
            hours: validate.text(input.hours, "Opening hours", 120, false),
            hoursClosed: validate.text(input.hoursClosed, "Closed days", 120, false),
            mapSearch: validate.text(input.mapSearch, "Map location", 160, false)
        };
    },
    brand: function (input) {
        return {
            brand: validate.text(input.brand, "Company name", 60, true),
            logo: validate.image(input.logo, "Logo"),
            favicon: validate.image(input.favicon, "Favicon"),
            footerTagline: validate.text(input.footerTagline, "Footer text", 200, false),
            copyright: validate.text(input.copyright, "Copyright line", 200, false)
        };
    },
    social: function (input) {
        const clean = {};
        SOCIAL_NETWORKS.forEach(function (network) {
            clean[network] = httpsLink(input[network], "Social link (" + network + ")");
        });
        return clean;
    },
    navigation: function (input) {
        const items = Array.isArray(input.navigation) ? input.navigation : [];
        if (items.length === 0 || items.length > 10) {
            validate.fail("Menu", "use 1 to 10 menu links.");
        }
        const ids = [];
        const navigation = items.map(function (item, index) {
            const label = "Menu link " + (index + 1);
            let id = validate.text(item && item.id, label + " id", 40, false) || validate.makeSlug(item && item.label);
            id = id.toLowerCase();
            if (!/^[a-z0-9-]+$/.test(id) || ids.indexOf(id) !== -1) {
                validate.fail(label, "each link needs a different id (small letters, numbers, dashes).");
            }
            ids.push(id);
            return {
                id: id,
                label: validate.text(item.label, label + " text", 40, true),
                path: validate.link(item.path, label + " address", true)
            };
        });
        const button = input.menuButton || {};
        const footerLinks = validate.textList(input.footerLinks, "Footer links", 10, 40).filter(function (id) {
            return ids.indexOf(id) !== -1;
        });
        return {
            navigation: navigation,
            menuButton: {
                label: validate.text(button.label, "Menu button text", 40, true),
                path: validate.link(button.path, "Menu button address", true)
            },
            footerLinks: footerLinks
        };
    },
    offers: function (input) {
        const flash = input.flashOffer || {};
        const launch = input.launchOffer || {};
        return {
            flashOffer: {
                show: validate.boolean(flash.show),
                propertySlug: validate.slug(flash.propertySlug, "Flash offer home", false),
                saving: validate.text(flash.saving, "Flash offer saving", 30, false),
                offerPrice: validate.text(flash.offerPrice, "Flash offer price", 30, false),
                headline: validate.text(flash.headline, "Flash offer headline", 160, false),
                perks: validate.textList(flash.perks, "Flash offer perks", 6, 120),
                endsOn: date(flash.endsOn, "Flash offer last day"),
                note: validate.text(flash.note, "Flash offer note", 300, false)
            },
            launchOffer: {
                show: validate.boolean(launch.show),
                label: validate.text(launch.label, "Launch offer label", 40, false),
                name: validate.text(launch.name, "Launch offer project", 80, false),
                place: validate.text(launch.place, "Launch offer place", 60, false),
                homes: validate.text(launch.homes, "Launch offer homes", 80, false),
                oldPrice: validate.text(launch.oldPrice, "Launch offer old price", 40, false),
                offerPrice: validate.text(launch.offerPrice, "Launch offer price", 40, false),
                note: validate.text(launch.note, "Launch offer note", 160, false),
                image: validate.image(launch.image, "Launch offer image")
            },
            affordableLimitCr: validate.decimal(input.affordableLimitCr, "Affordable limit (crore)", 0, 1000) || 2
        };
    },
    // Page text: { "home.1.h1": "Trusted homes. *Bought direct.*", "home.1.img1": "photo.webp", ... }
    content: function (input) {
        const keys = Object.keys(input || {});
        if (keys.length > 800) {
            validate.fail("Website content", "too many fields.");
        }
        const clean = {};
        keys.forEach(function (key) {
            if (!/^[a-z0-9-]+(\.[a-z0-9-]+){1,4}$/.test(key)) {
                validate.fail("Website content", "unknown field " + key.slice(0, 40) + ".");
            }
            const value = input[key];
            if (value === null || value === undefined || value === "") {
                return;   // empty = keep the text written in the page
            }
            if (/\.img\d*$/.test(key)) {
                clean[key] = validate.image(value, "Image " + key);
            } else if (/\.link\d*$/.test(key)) {
                clean[key] = validate.link(value, "Link " + key, false);
            } else {
                const textValue = validate.text(value, "Text " + key, 5000, false);
                const pattern = /\[([^\]]{1,200})\]\(([^)\s]{1,500})\)/g;
                let match = pattern.exec(textValue);
                while (match) {
                    validate.link(match[2], "Text " + key + " (link)", true);
                    match = pattern.exec(textValue);
                }
                clean[key] = textValue;
            }
        });
        return clean;
    },
    chatbot: function (input) {
        return {
            welcomeTitle: validate.text(input.welcomeTitle, "Welcome title", 120, false),
            welcomeText: validate.text(input.welcomeText, "Welcome message", 400, false),
            instructions: validate.text(input.instructions, "Extra instructions", 6000, false),
            knowledge: validate.text(input.knowledge, "Extra knowledge", 12000, false),
            fallbackMessage: validate.text(input.fallbackMessage, "Fallback message", 600, false)
        };
    }
};

// What each group looks like right now (saved value, or the site-config.js default)
function currentValues() {
    const config = knowledge.siteConfig;
    return {
        contact: {
            email: config.email, phone: config.phone, phoneLink: config.phoneLink, addressLines: config.addressLines,
            hours: config.hours, hoursClosed: config.hoursClosed, mapSearch: config.mapSearch
        },
        brand: {
            brand: config.brand, logo: config.logo || "", favicon: config.favicon || "",
            footerTagline: config.footerTagline || "", copyright: config.copyright || ""
        },
        social: Object.assign({ facebook: "", instagram: "", linkedin: "", youtube: "", x: "", whatsapp: "" }, config.social || {}),
        navigation: { navigation: config.navigation, menuButton: config.menuButton, footerLinks: config.footerLinks },
        offers: { flashOffer: config.flashOffer, launchOffer: config.launchOffer, affordableLimitCr: config.affordableLimitCr },
        content: contentStore.getContent(),
        chatbot: Object.assign({ welcomeTitle: "", welcomeText: "", instructions: "", knowledge: "", fallbackMessage: "" },
            contentStore.getChatbotSettings())
    };
}

async function getAll() {
    return { groups: currentValues(), sources: contentStore.getSources() };
}

async function save(admin, key, input) {
    const clean = GROUPS[key];
    if (!clean) {
        throw new AppError(404, "Unknown settings group.", "not_found");
    }
    const value = clean(input || {});
    const result = await db().from("site_settings")
        .upsert({ key: key, value: value, updated_by: admin.user_id }, { onConflict: "key" })
        .select("key, value, updated_at").single();
    if (result.error) {
        throw failed("save the settings", result.error);
    }
    await afterChange(admin, "update", "settings", key, "Updated website settings: " + key);
    return currentValues()[key];
}

// "Reset to default": removes the saved row, so site-config.js / the page text is used again
async function reset(admin, key) {
    if (!GROUPS[key]) {
        throw new AppError(404, "Unknown settings group.", "not_found");
    }
    const result = await db().from("site_settings").delete().eq("key", key);
    if (result.error) {
        throw failed("reset the settings", result.error);
    }
    await afterChange(admin, "reset", "settings", key, "Reset website settings to the defaults: " + key);
    return currentValues()[key];
}

module.exports = {
    GROUP_KEYS: Object.keys(GROUPS),
    getAll: getAll,
    save: save,
    reset: reset
};
