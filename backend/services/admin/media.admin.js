/* =====================================================================
   ADMIN: MEDIA LIBRARY (backend/services/admin/media.admin.js)

   Uploaded images live in the Supabase Storage bucket "site-media"
   (public to read, only the backend can write). Each upload also gets a
   row in the "media" table (folder, alt text, size...).
   The photos that came with the website (the IMAGES folder) are listed
   too, read-only, so they can be picked in the forms.

   Safety: only real JPEG / PNG / WebP / GIF / AVIF files are accepted
   (checked by their first bytes, not just the name), max 8 MB.
   SVG uploads are refused because they can contain scripts.
   PDF documents (brochures, floor plan files) are accepted separately by
   uploadDocument(), max 20 MB; they are listed only when ?kind=document,
   so the image pickers never show them.
   ===================================================================== */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const config = require("../../config");
const validate = require("../../utils/validate.js");
const AppError = require("../../utils/app-error.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");

const FOLDERS = ["properties", "blogs", "site", "testimonials", "general"];
const IMAGES_FOLDER = path.join(__dirname, "..", "..", "..", "IMAGES");

// What kind of image is this? (by its first bytes) -> { mime, ext } or null
function detectImage(buffer) {
    if (!buffer || buffer.length < 12) {
        return null;
    }
    if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
        return { mime: "image/jpeg", ext: "jpg" };
    }
    if (buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) {
        return { mime: "image/png", ext: "png" };
    }
    if (buffer.slice(0, 4).toString("ascii") === "RIFF" && buffer.slice(8, 12).toString("ascii") === "WEBP") {
        return { mime: "image/webp", ext: "webp" };
    }
    if (buffer.slice(0, 6).toString("ascii") === "GIF87a" || buffer.slice(0, 6).toString("ascii") === "GIF89a") {
        return { mime: "image/gif", ext: "gif" };
    }
    if (buffer.slice(4, 12).toString("ascii") === "ftypavif") {
        return { mime: "image/avif", ext: "avif" };
    }
    return null;
}

function checkUpload(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new AppError(400, "No image was received.", "no_file");
    }
    if (buffer.length > config.storage.maxUploadBytes) {
        throw new AppError(413, "The image is too big. Please use an image under 8 MB.", "too_big");
    }
    const kind = detectImage(buffer);
    if (!kind) {
        throw new AppError(400, "Only JPEG, PNG, WebP, GIF or AVIF images can be uploaded.", "bad_file_type");
    }
    return kind;
}

function bucket() {
    return db().storage.from(config.storage.bucket);
}

function storageFailed(action, error) {
    const message = String(error.message || "");
    if (/bucket not found/i.test(message)) {
        return new AppError(503, "The image storage bucket is missing. Run backend/supabase/admin_cms.sql in Supabase.", "bucket_missing");
    }
    console.error("Media: could not " + action + ":", message);
    return new AppError(500, "Could not " + action + ". Please try again.", "storage_error");
}

/* ---------- PDF DOCUMENTS ----------
   A real PDF starts with "%PDF-". Saved like an image (bucket + media row),
   with mime_type application/pdf. */
function checkDocument(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new AppError(400, "No file was received.", "no_file");
    }
    if (buffer.length > config.storage.maxDocumentBytes) {
        throw new AppError(413, "The PDF is too big. Please use a file under 20 MB.", "too_big");
    }
    if (buffer.slice(0, 5).toString("ascii") !== "%PDF-") {
        throw new AppError(400, "Only PDF files can be uploaded here.", "bad_file_type");
    }
}

/* options: { folder, fileName } */
async function uploadDocument(admin, buffer, options) {
    checkDocument(buffer);
    const folder = validate.oneOf(options.folder || "properties", "Folder", FOLDERS, "properties");
    const originalName = validate.text(options.fileName, "File name", 160, false).replace(/[^A-Za-z0-9._ -]/g, "") || "document.pdf";
    const storagePath = folder + "/documents/" + new Date().getFullYear() + "/" + crypto.randomUUID() + ".pdf";

    const stored = await bucket().upload(storagePath, buffer, { contentType: "application/pdf", upsert: false, cacheControl: "300" });
    if (stored.error) {
        if (/mime|not allowed|not supported/i.test(String(stored.error.message || ""))) {
            throw new AppError(503, "PDF uploads need a database update first: run backend/supabase/property_complete_details.sql in Supabase.", "pdf_not_allowed");
        }
        throw storageFailed("upload the PDF", stored.error);
    }
    const url = bucket().getPublicUrl(storagePath).data.publicUrl;

    const result = await db().from("media").insert([{
        storage_path: storagePath,
        url: url,
        folder: folder,
        file_name: originalName,
        mime_type: "application/pdf",
        size_bytes: buffer.length,
        alt_text: "",
        uploaded_by: admin.user_id
    }]).select("*").single();
    if (result.error) {
        await bucket().remove([storagePath]);   // do not leave a file without its row
        throw failed("save the document details", result.error);
    }
    await afterChange(admin, "upload", "media", result.data.id, "Uploaded PDF \"" + originalName + "\" to " + folder);
    return result.data;
}

/* options: { folder, fileName, alt } */
async function upload(admin, buffer, options) {
    const kind = checkUpload(buffer);
    const folder = validate.oneOf(options.folder || "general", "Folder", FOLDERS, "general");
    const originalName = validate.text(options.fileName, "File name", 160, false).replace(/[^A-Za-z0-9._ -]/g, "") || "image";
    const alt = validate.text(options.alt, "Alt text", 200, false);
    const storagePath = folder + "/" + new Date().getFullYear() + "/" + crypto.randomUUID() + "." + kind.ext;

    // cacheControl 300 = browsers check for a new version every 5 minutes (so "Replace" shows soon)
    const stored = await bucket().upload(storagePath, buffer, { contentType: kind.mime, upsert: false, cacheControl: "300" });
    if (stored.error) {
        throw storageFailed("upload the image", stored.error);
    }
    const url = bucket().getPublicUrl(storagePath).data.publicUrl;

    const result = await db().from("media").insert([{
        storage_path: storagePath,
        url: url,
        folder: folder,
        file_name: originalName,
        mime_type: kind.mime,
        size_bytes: buffer.length,
        alt_text: alt,
        uploaded_by: admin.user_id
    }]).select("*").single();
    if (result.error) {
        await bucket().remove([storagePath]);   // do not leave a file without its row
        throw failed("save the image details", result.error);
    }
    await afterChange(admin, "upload", "media", result.data.id, "Uploaded image \"" + originalName + "\" to " + folder);
    return result.data;
}

// Same address, new picture: every page that uses the image shows the new one
async function replace(admin, id, buffer) {
    const kind = checkUpload(buffer);
    const existing = await get(id);
    if (existing.mime_type !== kind.mime) {
        throw new AppError(400, "Please replace it with the same kind of image (" + existing.mime_type.replace("image/", "").toUpperCase() + "), so the address stays the same.", "type_mismatch");
    }
    const stored = await bucket().upload(existing.storage_path, buffer, { contentType: kind.mime, upsert: true, cacheControl: "300" });
    if (stored.error) {
        throw storageFailed("replace the image", stored.error);
    }
    const result = await db().from("media").update({ size_bytes: buffer.length, version: existing.version + 1 })
        .eq("id", existing.id).select("*").single();
    if (result.error) {
        throw failed("save the image details", result.error);
    }
    await afterChange(admin, "replace", "media", id, "Replaced image \"" + existing.file_name + "\"");
    return result.data;
}

async function get(id) {
    const result = await db().from("media").select("*").eq("id", checkId(id)).maybeSingle();
    if (result.error) {
        throw failed("read the image", result.error);
    }
    return mustExist(result.data, "Image");
}

// changes: { alt, folder, fileName }
async function update(admin, id, changes) {
    const existing = await get(id);
    const row = {
        alt_text: validate.text(changes.alt, "Alt text", 200, false),
        folder: validate.oneOf(changes.folder || existing.folder, "Folder", FOLDERS, existing.folder),
        file_name: validate.text(changes.fileName, "File name", 160, false) || existing.file_name
    };
    const result = await db().from("media").update(row).eq("id", existing.id).select("*").single();
    if (result.error) {
        throw failed("save the image details", result.error);
    }
    await afterChange(admin, "update", "media", id, "Updated image details \"" + row.file_name + "\"");
    return result.data;
}

/* Where is this image used? Looks through homes, blogs, testimonials and
   website settings. Returns [{ type, name }]. */
async function usage(url) {
    const database = db();
    const used = [];
    const [homes, blogs, reviews, settings] = await Promise.all([
        database.from("properties").select("*"),
        database.from("blogs").select("title, image, og_image"),
        database.from("testimonials").select("name, photo"),
        database.from("site_settings").select("key, value")
    ]);
    (homes.data || []).forEach(function (row) {
        if (JSON.stringify([row.image, row.og_image, row.gallery, row.floor_plans, row.documents]).indexOf(url) !== -1) {
            used.push({ type: "Property", name: row.name });
        }
    });
    (blogs.data || []).forEach(function (row) {
        if (row.image === url || row.og_image === url) {
            used.push({ type: "Blog", name: row.title });
        }
    });
    (reviews.data || []).forEach(function (row) {
        if (row.photo === url) {
            used.push({ type: "Testimonial", name: row.name });
        }
    });
    (settings.data || []).forEach(function (row) {
        if (JSON.stringify(row.value).indexOf(url) !== -1) {
            used.push({ type: "Website settings", name: row.key });
        }
    });
    return used;
}

// force = true deletes even when the image is still used somewhere
async function remove(admin, id, force) {
    const existing = await get(id);
    const used = await usage(existing.url);
    if (used.length > 0 && !force) {
        const error = new AppError(409, "This image is still used by: " + used.map(function (item) {
            return item.type + " \"" + item.name + "\"";
        }).slice(0, 5).join(", ") + ". Replace it there first, or delete anyway.", "in_use");
        error.details = used;
        throw error;
    }
    const removed = await bucket().remove([existing.storage_path]);
    if (removed.error) {
        throw storageFailed("delete the image file", removed.error);
    }
    const result = await db().from("media").delete().eq("id", existing.id);
    if (result.error) {
        throw failed("delete the image details", result.error);
    }
    await afterChange(admin, "delete", "media", id, "Deleted image \"" + existing.file_name + "\"");
}

/* ?folder=&search=&page=&kind=document (PDFs; otherwise images only) */
async function list(query) {
    const page = validate.paging(query, 24);
    let request = db().from("media").select("*", { count: "exact" });
    if (query.kind === "document") {
        request = request.eq("mime_type", "application/pdf");
    } else {
        request = request.like("mime_type", "image/%");
    }
    if (query.folder && FOLDERS.indexOf(query.folder) !== -1) {
        request = request.eq("folder", query.folder);
    }
    const term = validate.searchTerm(query.search);
    if (term) {
        request = request.or("file_name.ilike.%" + term + "%,alt_text.ilike.%" + term + "%");
    }
    const result = await request.order("created_at", { ascending: false }).range(page.offset, page.offset + page.limit - 1);
    if (result.error) {
        throw failed("list the images", result.error);
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

// The photos that came with the website (IMAGES folder), read-only
function siteImages() {
    let names = [];
    try {
        names = fs.readdirSync(IMAGES_FOLDER).filter(function (name) {
            return /\.(webp|jpe?g|png|gif|avif|svg)$/i.test(name);
        });
    } catch (error) {
        names = [];
    }
    // Photos collected for each home: IMAGES/properties/<slug>/<file>
    let homeFolders = [];
    try {
        homeFolders = fs.readdirSync(path.join(IMAGES_FOLDER, "properties"), { withFileTypes: true }).filter(function (entry) {
            return entry.isDirectory() && /^[a-z0-9-]+$/.test(entry.name);
        });
    } catch (error) {
        homeFolders = [];
    }
    // Each home folder: its photos, and the photos in its room folders (exterior/, kitchen/...)
    homeFolders.forEach(function (folder) {
        const homePath = path.join(IMAGES_FOLDER, "properties", folder.name);
        try {
            fs.readdirSync(homePath, { withFileTypes: true }).forEach(function (entry) {
                if (entry.isFile() && /^[A-Za-z0-9._-]+\.(webp|jpe?g|png|avif)$/i.test(entry.name)) {
                    names.push("properties/" + folder.name + "/" + entry.name);
                } else if (entry.isDirectory() && /^[a-z0-9-]+$/.test(entry.name)) {
                    fs.readdirSync(path.join(homePath, entry.name)).forEach(function (file) {
                        if (/^[A-Za-z0-9._-]+\.(webp|jpe?g|png|avif)$/i.test(file)) {
                            names.push("properties/" + folder.name + "/" + entry.name + "/" + file);
                        }
                    });
                }
            });
        } catch (error) {
            // an unreadable folder is skipped
        }
    });
    return names.sort().map(function (name) {
        return { name: name, url: "/IMAGES/" + name };
    });
}

module.exports = {
    FOLDERS: FOLDERS,
    upload: upload,
    uploadDocument: uploadDocument,
    replace: replace,
    get: get,
    update: update,
    usage: usage,
    remove: remove,
    list: list,
    siteImages: siteImages,
    detectImage: detectImage
};
