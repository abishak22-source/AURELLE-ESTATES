/* =====================================================================
   INPUT CHECKS FOR THE ADMIN PANEL (backend/utils/validate.js)

   Every value the admin panel sends is checked here before it is saved.
   Each helper returns a clean value or throws a 400 error that names the
   field, e.g. "Price: please keep it under 40 characters."
   ===================================================================== */
const config = require("../config");
const AppError = require("./app-error.js");

function fail(label, message) {
    throw new AppError(400, label + ": " + message, "invalid_input");
}

// Text: trimmed, with a maximum length. required = must not be empty.
function text(value, label, max, required) {
    let clean = "";
    if (value !== undefined && value !== null) {
        if (typeof value !== "string" && typeof value !== "number") {
            fail(label, "please enter text.");
        }
        clean = String(value).replace(/\u0000/g, "").trim();
    }
    if (required && clean === "") {
        fail(label, "this field is required.");
    }
    if (clean.length > max) {
        fail(label, "please keep it under " + max + " characters.");
    }
    return clean;
}

// Whole number between min and max. Empty -> fallback (may be null).
function integer(value, label, min, max, fallback) {
    if (value === undefined || value === null || value === "") {
        return fallback;
    }
    const number = Number(value);
    if (!Number.isInteger(number) || number < min || number > max) {
        fail(label, "please enter a whole number from " + min + " to " + max + ".");
    }
    return number;
}

// Number with decimals (e.g. price in lakh). Empty -> null.
function decimal(value, label, min, max) {
    if (value === undefined || value === null || value === "") {
        return null;
    }
    const number = Number(value);
    if (!isFinite(number) || number < min || number > max) {
        fail(label, "please enter a number from " + min + " to " + max + ".");
    }
    return Math.round(number * 100) / 100;
}

function boolean(value) {
    return value === true || value === "true" || value === 1 || value === "1" || value === "on";
}

// One of a fixed list of values
function oneOf(value, label, allowed, fallback) {
    if (value === undefined || value === null || value === "") {
        return fallback;
    }
    if (allowed.indexOf(value) === -1) {
        fail(label, "please choose one of: " + allowed.join(", ") + ".");
    }
    return value;
}

// Web-address name: small letters, numbers and "-" (e.g. the-banyan-house-adyar)
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
function slug(value, label, required) {
    const clean = text(value, label, 120, required).toLowerCase();
    if (clean !== "" && !SLUG_PATTERN.test(clean)) {
        fail(label, "use small letters, numbers and single dashes only (e.g. my-new-home).");
    }
    return clean;
}

// "The Banyan House, Adyar!" -> "the-banyan-house-adyar"
function makeSlug(textValue) {
    return String(textValue || "").toLowerCase()
        .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100);
}

// An image: a file name from the IMAGES folder, or an image uploaded to our
// own Supabase Storage bucket. Anything else (other websites, "javascript:") is refused.
function storagePrefix() {
    return config.supabase.url.replace(/\/$/, "") + "/storage/v1/object/public/" + config.storage.bucket + "/";
}
function image(value, label) {
    const clean = text(value, label, 600, false);
    if (clean === "") {
        return "";
    }
    if (/^[A-Za-z0-9._-]+\.(webp|jpe?g|png|gif|avif|svg)$/i.test(clean)) {
        return clean;
    }
    // A photo in a sub-folder of IMAGES, e.g. properties/the-banyan-house-adyar/kitchen-01.webp
    // (folder names: letters, numbers, "-" and "_" only, so ".." is impossible)
    if (/^([A-Za-z0-9_-]+\/){1,3}[A-Za-z0-9._-]+\.(webp|jpe?g|png|gif|avif)$/i.test(clean)) {
        return clean;
    }
    if (config.supabase.url && clean.indexOf(storagePrefix()) === 0 && !/[\s"'<>]/.test(clean)) {
        return clean;
    }
    fail(label, "choose an image from the media library.");
}

// A link: a page of this website ("PAGES/contact/"), a full https:// address,
// an email (mailto:) or a phone number (tel:). Never "javascript:".
function link(value, label, required) {
    const clean = text(value, label, 500, required);
    if (clean === "") {
        return "";
    }
    if (/[\s"'<>\\]/.test(clean)) {
        fail(label, "a link cannot contain spaces or quotes.");
    }
    if (/^https?:\/\/[^/]/i.test(clean) || /^mailto:[^@\s]+@[^@\s]+$/i.test(clean) || /^tel:\+?[0-9-]{5,20}$/i.test(clean)) {
        return clean;
    }
    if (/^[a-z]+:/i.test(clean) || clean.indexOf("//") === 0) {
        fail(label, "use a page of this website, https://..., mailto: or tel:.");
    }
    return clean;   // a page of this website, e.g. PAGES/contact/#enquiry
}

// A list of short texts (amenities, tags...)
function textList(value, label, maxItems, maxLength) {
    if (value === undefined || value === null || value === "") {
        return [];
    }
    if (!Array.isArray(value)) {
        fail(label, "must be a list.");
    }
    if (value.length > maxItems) {
        fail(label, "please keep it to " + maxItems + " items or fewer.");
    }
    const list = [];
    value.forEach(function (item, index) {
        const clean = text(item, label + " " + (index + 1), maxLength, false);
        if (clean !== "" && list.indexOf(clean) === -1) {
            list.push(clean);
        }
    });
    return list;
}

// Paging for lists: ?page=2&perPage=20 -> { offset, limit, page }
function paging(query, defaultPerPage) {
    const perPage = integer(query.perPage, "Per page", 1, 100, defaultPerPage || 20);
    const page = integer(query.page, "Page", 1, 100000, 1);
    return { page: page, limit: perPage, offset: (page - 1) * perPage };
}

// Search text that is safe inside a Supabase "or(...ilike...)" filter
function searchTerm(value) {
    return String(value || "").replace(/[%,()*\\:"']/g, " ").trim().slice(0, 80);
}

module.exports = {
    fail: fail,
    text: text,
    integer: integer,
    decimal: decimal,
    boolean: boolean,
    oneOf: oneOf,
    slug: slug,
    makeSlug: makeSlug,
    image: image,
    link: link,
    textList: textList,
    paging: paging,
    searchTerm: searchTerm,
    storagePrefix: storagePrefix
};
