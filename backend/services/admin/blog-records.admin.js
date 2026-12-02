/* =====================================================================
   ADMIN: BLOG RECORDS (backend/services/admin/blog-records.admin.js)

   Kept separately for EACH blog (by its id):
      1. media       blog_media: gallery / supporting images
      2. documents   blog_documents: supporting documents (sources,
                     research, press...) - see record-documents.admin.js
      3. related     blog_properties: the properties the blog refers to
      4. records()   all of it for one blog

   The blog's own text, featured image, author, category, tags, SEO and
   publish status stay in the "blogs" table (blogs.admin.js).
   Every query is filtered by the blog id, so blogs never share records.
   ===================================================================== */
const validate = require("../../utils/validate.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");
const { makeDocuments, recordsFailed } = require("./record-documents.admin.js");

const documents = makeDocuments({
    table: "blog_documents",
    parentColumn: "blog_id",
    parentTable: "blogs",
    parentLabel: "Blog",
    parentName: "title",
    categories: [
        { value: "source", label: "Source / reference" },
        { value: "research", label: "Research / data" },
        { value: "guide", label: "Guide / checklist" },
        { value: "press", label: "Press / news" },
        { value: "image_credit", label: "Image credit / licence" },
        { value: "other", label: "Other document" }
    ],
    checklist: []
});

async function blog(blogId) {
    const result = await db().from("blogs").select("id, title, slug").eq("id", checkId(blogId)).maybeSingle();
    if (result.error) {
        throw failed("read the blog", result.error);
    }
    return mustExist(result.data, "Blog");
}


// ---------- 1. MEDIA (gallery / supporting images) ----------
function cleanMedia(input) {
    const url = validate.image(input.url, "Image");
    if (!url) {
        validate.fail("Image", "please choose an image.");
    }
    return {
        url: url,
        alt_text: validate.text(input.alt, "Image description (alt text)", 200, false),
        caption: validate.text(input.caption, "Caption", 200, false),
        sort_order: validate.integer(input.sortOrder, "Order", 0, 10000, 0)
    };
}

async function getMedia(blogId, mediaId) {
    const result = await db().from("blog_media").select("*").eq("id", checkId(mediaId)).eq("blog_id", checkId(blogId)).maybeSingle();
    if (result.error) {
        throw recordsFailed("read the image", result.error);
    }
    return mustExist(result.data, "Image");
}

async function createMedia(admin, blogId, input) {
    const post = await blog(blogId);
    const row = cleanMedia(input);
    row.blog_id = post.id;
    row.created_by = admin.user_id;
    // New images go last
    const last = await db().from("blog_media").select("sort_order").eq("blog_id", post.id).order("sort_order", { ascending: false }).limit(1);
    if (last.error) {
        throw recordsFailed("read the blog images", last.error);
    }
    if (!input.sortOrder && last.data.length > 0) {
        row.sort_order = last.data[0].sort_order + 1;
    }
    const result = await db().from("blog_media").insert([row]).select("*").single();
    if (result.error) {
        throw recordsFailed("add the image", result.error);
    }
    await afterChange(admin, "create", "blog_media", result.data.id, "Added an image to blog \"" + post.title + "\"");
    return result.data;
}

async function updateMedia(admin, blogId, mediaId, input) {
    const existing = await getMedia(blogId, mediaId);
    const row = cleanMedia(Object.assign({ url: existing.url, sortOrder: existing.sort_order }, input));
    const result = await db().from("blog_media").update(row).eq("id", existing.id).eq("blog_id", existing.blog_id).select("*").single();
    if (result.error) {
        throw recordsFailed("save the image", result.error);
    }
    await afterChange(admin, "update", "blog_media", existing.id, "Updated a blog image");
    return result.data;
}

async function removeMedia(admin, blogId, mediaId) {
    const existing = await getMedia(blogId, mediaId);
    const result = await db().from("blog_media").delete().eq("id", existing.id).eq("blog_id", existing.blog_id);
    if (result.error) {
        throw recordsFailed("delete the image", result.error);
    }
    await afterChange(admin, "delete", "blog_media", existing.id, "Removed a blog image");
}


// ---------- 3. RELATED PROPERTIES ----------
// propertyIds: the full new list (in order). Others are removed.
async function setRelated(admin, blogId, propertyIds) {
    const post = await blog(blogId);
    let ids = [];
    if (Array.isArray(propertyIds)) {
        ids = propertyIds;
    }
    if (ids.length > 12) {
        validate.fail("Related properties", "please choose 12 properties or fewer.");
    }
    const clean = [];
    ids.forEach(function (id) {
        const value = checkId(id);
        if (clean.indexOf(value) === -1) {
            clean.push(value);
        }
    });
    if (clean.length > 0) {
        const found = await db().from("properties").select("id").in("id", clean);
        if (found.error) {
            throw failed("check the properties", found.error);
        }
        if (found.data.length !== clean.length) {
            validate.fail("Related properties", "one of the properties no longer exists. Reload the page and try again.");
        }
    }
    // Remove the ones no longer chosen, then add / re-order the chosen ones
    let removeRequest = db().from("blog_properties").delete().eq("blog_id", post.id);
    if (clean.length > 0) {
        removeRequest = removeRequest.not("property_id", "in", "(" + clean.join(",") + ")");
    }
    const removed = await removeRequest;
    if (removed.error) {
        throw recordsFailed("update the related properties", removed.error);
    }
    if (clean.length > 0) {
        const rows = clean.map(function (id, index) {
            return { blog_id: post.id, property_id: id, sort_order: index };
        });
        const saved = await db().from("blog_properties").upsert(rows, { onConflict: "blog_id,property_id" });
        if (saved.error) {
            throw recordsFailed("save the related properties", saved.error);
        }
    }
    await afterChange(admin, "update", "blog_properties", post.id, "Set " + clean.length + " related properties for blog \"" + post.title + "\"");
    return clean.length;
}


// ---------- 4. EVERYTHING FOR ONE BLOG ----------
async function records(blogId) {
    const post = await blog(blogId);
    const [media, related] = await Promise.all([
        db().from("blog_media").select("*").eq("blog_id", post.id).order("sort_order").order("created_at"),
        db().from("blog_properties").select("property_id, sort_order").eq("blog_id", post.id).order("sort_order")
    ]);
    const firstError = media.error || related.error;
    if (firstError) {
        const problem = recordsFailed("read the blog records", firstError);
        if (problem.status === 503) {
            return { blog: post, setupNeeded: true, message: problem.message };
        }
        throw problem;
    }
    const docs = await documents.list(post.id);
    let relatedProperties = [];
    const ids = related.data.map(function (row) { return row.property_id; });
    if (ids.length > 0) {
        const homes = await db().from("properties").select("id, name, slug, location, image, is_published").in("id", ids);
        if (homes.error) {
            throw failed("read the related properties", homes.error);
        }
        // keep the chosen order
        relatedProperties = ids.map(function (id) {
            return homes.data.find(function (home) { return home.id === id; });
        }).filter(Boolean);
    }
    return {
        blog: post,
        setupNeeded: false,
        media: media.data,
        documents: docs.items,
        documentStats: docs.stats,
        relatedProperties: relatedProperties
    };
}

module.exports = {
    documents: documents,
    createMedia: createMedia,
    updateMedia: updateMedia,
    removeMedia: removeMedia,
    setRelated: setRelated,
    records: records
};
