/* =====================================================================
   CONTENT STORE (backend/services/content-store.service.js)

   The ONE place where the backend keeps the website content in memory:
   homes, blogs, chatbot FAQs, testimonials, categories and site settings.

   Where each part comes from:
      - its Supabase table, when that table exists and has rows
      - otherwise the original file (JS/properties-data.js, JS/blogs-data.js,
        backend/data/faq.js, JS/site-config.js) - so the website keeps
        working before the database is set up.

   When is it refreshed?
      - when the server starts
      - straight after every change in the admin panel (refresh())
      - every 60 seconds (in case someone edits a table in Supabase directly)

   The website gets the same data from GET /api/public/site-data.js, so a
   change in the admin panel shows on the next page load.
   ===================================================================== */
const { database, isMissingTable } = require("../utils/supabase.js");
const knowledge = require("./knowledge.service.js");

// The lists the rest of the backend already uses. We change their CONTENTS
// (never replace them), so every file holding them sees the new data.
const fileProperties = require("../../JS/properties-data.js").propertyListings;
const fileBlogs = require("../../JS/blogs-data.js").blogPosts;
const fileFaq = require("../data/faq.js");
const siteConfig = knowledge.siteConfig;

// Copies of the original files, used whenever a table is missing or empty
const DEFAULTS = {
    properties: structuredClone(fileProperties),
    blogs: structuredClone(fileBlogs),
    faq: structuredClone(fileFaq),
    siteConfig: structuredClone(siteConfig),
    categories: [
        { slug: "apartment", name: "Apartment" },
        { slug: "villa", name: "Villa" },
        { slug: "independent-house", name: "Independent house" },
        { slug: "plot", name: "Plot" },
        { slug: "penthouse", name: "Penthouse" }
    ]
};

// Change 60 to refresh more or less often (seconds)
const REFRESH_SECONDS = 60;

const state = {
    loadedAt: null,
    sources: { properties: "file", blogs: "file", faqs: "file", settings: "file", testimonials: "file", categories: "file" },
    categories: structuredClone(DEFAULTS.categories),
    blogCategories: [],
    testimonials: [],
    content: {},          // page text and images from site_settings "content"
    chatbot: {}           // chatbot texts from site_settings "chatbot"
};
const warned = {};        // print each "table missing" warning only once


/* ---------- 1. HELPERS ---------- */

function twoDigits(number) {
    if (number < 10) {
        return "0" + number;
    }
    return String(number);
}

// Replace the contents of a list, keeping the same list object
function replaceList(list, newItems) {
    list.splice(0, list.length);
    newItems.forEach(function (item) {
        list.push(item);
    });
}

// Replace the contents of an object, keeping the same object
function replaceObject(target, source) {
    Object.keys(target).forEach(function (key) {
        delete target[key];
    });
    Object.assign(target, source);
}

function warnOnce(table, error) {
    if (warned[table]) {
        return;
    }
    warned[table] = true;
    if (isMissingTable(error)) {
        console.warn("Content: the '" + table + "' table is not set up yet - using the website files. " +
            "Run the SQL files in backend/supabase/ (see README).");
    } else {
        console.warn("Content: could not read '" + table + "' (" + error.message + ") - using the website files.");
    }
}

// Runs a query; returns the rows, or null when the table is missing / failed
async function rows(table, buildQuery) {
    const db = database();
    if (!db) {
        return null;
    }
    const result = await buildQuery(db.from(table));
    if (result.error) {
        warnOnce(table, result.error);
        return null;
    }
    delete warned[table];
    return result.data;
}

// Number of rows in a table (published or not); null when the table is missing
async function countRows(table) {
    const db = database();
    if (!db) {
        return null;
    }
    // (a "head" count says nothing when the table is missing, so one row is asked for)
    const result = await db.from(table).select("*", { count: "exact" }).limit(1);
    if (result.error) {
        warnOnce(table, result.error);
        return null;
    }
    return result.count;
}


/* ---------- 2. DATABASE ROW -> WEBSITE SHAPE ----------
   The website files use names like typeLabel and highlights; the database
   uses type_label and amenities. These turn rows into the website shape. */
function propertyFromRow(row, index) {
    return {
        id: row.id,
        number: twoDigits(index + 1),
        slug: row.slug,
        name: row.name,
        location: row.location,
        area: row.area,
        type: row.category_slug,
        typeLabel: row.type_label,
        bedrooms: row.bedrooms,
        bathrooms: row.bathrooms,
        size: row.size,
        sizeSqft: row.size_sqft,
        price: row.price,
        priceLakh: row.price_lakh === null ? null : Number(row.price_lakh),
        status: row.status,
        possession: row.possession || undefined,
        featured: row.featured,
        tag: row.tag,
        image: row.image,
        imageText: row.image_alt,
        gallery: Array.isArray(row.gallery) ? row.gallery : [],
        description: row.description,
        highlights: Array.isArray(row.amenities) ? row.amenities : [],
        specifications: Array.isArray(row.specifications) ? row.specifications : [],
        seo: { title: row.seo_title, description: row.seo_description, image: row.og_image, noindex: row.noindex }
    };
}

function blogFromRow(row) {
    return {
        id: row.id,
        slug: row.slug,
        title: row.title,
        category: row.category,
        readMinutes: row.read_minutes,
        publishedOn: row.published_on,
        author: row.author,
        image: row.image,
        imageAlt: row.image_alt,
        excerpt: row.excerpt,
        intro: row.intro,
        blocks: Array.isArray(row.content) ? row.content : [],
        sections: Array.isArray(row.sections) ? row.sections : [],
        takeaways: Array.isArray(row.takeaways) ? row.takeaways : [],
        tags: Array.isArray(row.tags) ? row.tags : [],
        seo: { title: row.seo_title || "", description: row.seo_description || "", image: row.og_image || "", noindex: row.noindex === true }
    };
}

function faqFromRow(row) {
    const entry = { id: row.faq_key, topic: row.topic, questions: row.questions || [], answer: row.answer };
    if (row.action) {
        entry.action = row.action;
    }
    if (row.form) {
        entry.form = row.form;
    }
    return entry;
}


/* ---------- 3. SETTINGS -> SITE CONFIG ----------
   site_settings rows (key -> value) are laid over JS/site-config.js. */
function mergeSettings(settingRows) {
    const merged = structuredClone(DEFAULTS.siteConfig);
    const byKey = {};
    (settingRows || []).forEach(function (row) {
        byKey[row.key] = row.value || {};
    });

    // Flat groups: their fields sit directly in SITE_CONFIG
    ["contact", "brand", "navigation", "offers"].forEach(function (key) {
        if (byKey[key]) {
            Object.keys(byKey[key]).forEach(function (field) {
                merged[field] = byKey[key][field];
            });
        }
    });
    merged.social = byKey.social || merged.social || {};
    state.content = byKey.content || {};
    state.chatbot = byKey.chatbot || {};
    return merged;
}


/* ---------- 4. REFRESH ---------- */
let refreshing = null;
let refreshAgain = false;

async function loadEverything() {
    const [propertyRows, propertyCount, blogRows, blogCount, faqRows, faqCount, settingRows,
        testimonialRows, categoryRows, blogCategoryRows] = await Promise.all([
        rows("properties", function (q) { return q.select("*").eq("is_published", true).order("sort_order").order("created_at"); }),
        countRows("properties"),
        rows("blogs", function (q) { return q.select("*").eq("is_published", true).order("sort_order").order("published_on", { ascending: false }); }),
        countRows("blogs"),
        rows("faqs", function (q) { return q.select("*").eq("is_active", true).order("sort_order").order("created_at"); }),
        countRows("faqs"),
        rows("site_settings", function (q) { return q.select("key, value"); }),
        rows("testimonials", function (q) { return q.select("*").eq("is_published", true).order("sort_order").order("created_at", { ascending: false }); }),
        rows("property_categories", function (q) { return q.select("slug, name, description").order("sort_order").order("name"); }),
        rows("blog_categories", function (q) { return q.select("name").order("sort_order").order("name"); })
    ]);

    // Homes: the table is used once it has at least one row (published or draft)
    if (propertyRows && propertyCount > 0) {
        replaceList(fileProperties, propertyRows.map(propertyFromRow));
        state.sources.properties = "database";
    } else {
        replaceList(fileProperties, structuredClone(DEFAULTS.properties));
        state.sources.properties = "file";
    }

    if (blogRows && blogCount > 0) {
        replaceList(fileBlogs, blogRows.map(blogFromRow));
        state.sources.blogs = "database";
    } else {
        replaceList(fileBlogs, structuredClone(DEFAULTS.blogs));
        state.sources.blogs = "file";
    }

    if (faqRows && faqCount > 0) {
        replaceList(fileFaq, faqRows.map(faqFromRow));
        state.sources.faqs = "database";
    } else {
        replaceList(fileFaq, structuredClone(DEFAULTS.faq));
        state.sources.faqs = "file";
    }

    replaceObject(siteConfig, mergeSettings(settingRows));
    state.sources.settings = settingRows ? "database" : "file";

    // Testimonials: the table (when it exists) is the only source - never invented reviews
    if (testimonialRows) {
        state.testimonials = testimonialRows.map(function (row) {
            return { name: row.name, place: row.place, rating: row.rating, text: row.text, photo: row.photo };
        });
        siteConfig.customerReviews = state.testimonials;
        state.sources.testimonials = "database";
    } else {
        state.testimonials = DEFAULTS.siteConfig.customerReviews || [];
        state.sources.testimonials = "file";
    }

    if (categoryRows && categoryRows.length > 0) {
        state.categories = categoryRows;
        state.sources.categories = "database";
    } else {
        state.categories = structuredClone(DEFAULTS.categories);
        state.sources.categories = "file";
    }
    state.blogCategories = (blogCategoryRows || []).map(function (row) { return row.name; });

    // The search and the chatbot keep lookup lists made from this data: rebuild them
    require("./property.service.js").rebuild();
    require("./smart-answer.service.js").rebuild();
    state.loadedAt = new Date().toISOString();
}

// Reloads everything. Safe to call often: calls during a refresh are merged.
async function refresh() {
    if (refreshing) {
        refreshAgain = true;
        return refreshing;
    }
    refreshing = loadEverything()
        .catch(function (error) {
            console.warn("Content refresh failed: " + error.message);
        })
        .then(function () {
            refreshing = null;
            if (refreshAgain) {
                refreshAgain = false;
                return refresh();
            }
        });
    return refreshing;
}

let timer = null;
function start() {
    if (timer) {
        return refresh();
    }
    timer = setInterval(refresh, REFRESH_SECONDS * 1000);
    timer.unref();   // the timer alone never keeps the server running
    return refresh();
}


/* ---------- 5. WHAT THE WEBSITE GETS ---------- */

// The settings visitors may see (the chatbot's private instructions are left out)
function publicConfig() {
    const config = {
        brand: siteConfig.brand,
        email: siteConfig.email,
        phone: siteConfig.phone,
        phoneLink: siteConfig.phoneLink,
        addressLines: siteConfig.addressLines,
        hours: siteConfig.hours,
        hoursClosed: siteConfig.hoursClosed,
        mapSearch: siteConfig.mapSearch,
        navigation: siteConfig.navigation,
        menuButton: siteConfig.menuButton,
        footerLinks: siteConfig.footerLinks,
        flashOffer: siteConfig.flashOffer,
        launchOffer: siteConfig.launchOffer,
        affordableLimitCr: siteConfig.affordableLimitCr,
        customerReviews: state.testimonials,
        logo: siteConfig.logo || "",
        favicon: siteConfig.favicon || "",
        footerTagline: siteConfig.footerTagline || "",
        copyright: siteConfig.copyright || "",
        social: siteConfig.social || {},
        chatbot: {
            welcomeTitle: state.chatbot.welcomeTitle || "",
            welcomeText: state.chatbot.welcomeText || ""
        }
    };
    return config;
}

/* parts: which lists this page needs, e.g. ["properties", "blogs"].
   A list is only sent when it comes from the database - otherwise the
   website's own file already has the same data. */
function siteData(parts) {
    const data = {
        sources: state.sources,
        loadedAt: state.loadedAt,
        config: publicConfig(),
        content: state.content,
        categories: state.categories
    };
    if (parts.indexOf("properties") !== -1 && state.sources.properties === "database") {
        data.properties = fileProperties;
    }
    if (parts.indexOf("blogs") !== -1 && state.sources.blogs === "database") {
        data.blogs = fileBlogs;
    }
    return data;
}

module.exports = {
    start: start,
    refresh: refresh,
    siteData: siteData,
    publicConfig: publicConfig,
    getProperties: function () { return fileProperties; },
    getBlogs: function () { return fileBlogs; },
    getFaqs: function () { return fileFaq; },
    getCategories: function () { return state.categories; },
    getBlogCategories: function () { return state.blogCategories; },
    getChatbotSettings: function () { return state.chatbot; },
    getSources: function () { return state.sources; },
    getContent: function () { return state.content; },
    DEFAULTS: DEFAULTS,
    propertyFromRow: propertyFromRow,
    blogFromRow: blogFromRow
};
