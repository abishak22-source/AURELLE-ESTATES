/* =====================================================================
   ADMIN: IMPORT THE WEBSITE FILES (backend/services/admin/import.admin.js)

   Copies the content that is still in the website files into the
   database, so it can be managed in the admin panel:
      properties  <- JS/properties-data.js   (128 homes)
      blogs       <- JS/blogs-data.js        (8 blogs)
      faqs        <- backend/data/faq.js     (chatbot answers)
   Items that are already in the database (same slug / key) are SKIPPED,
   so importing twice never creates duplicates or overwrites your edits.
   Used by the dashboard button "Import website data" and by
       cd backend   then   npm run import-content
   ===================================================================== */
const AppError = require("../../utils/app-error.js");
const contentStore = require("../content-store.service.js");
const { priceInLakh } = require("../property.service.js");
const { sectionsToBlocks } = require("./blogs.admin.js");
const { sqftFromText } = require("./properties.admin.js");
const { db, failed, afterChange } = require("./common.js");

function propertyRows() {
    return contentStore.DEFAULTS.properties.map(function (home, index) {
        return {
            slug: home.slug,
            name: home.name,
            location: home.location || "",
            area: home.area || "",
            category_slug: home.type,
            type_label: home.typeLabel || "",
            bedrooms: home.bedrooms || 0,
            bathrooms: home.bathrooms || 0,
            size: home.size || "",
            size_sqft: sqftFromText(home.size),
            price: home.price || "",
            price_lakh: priceInLakh(home.price),
            status: home.status || "Ready to move",
            possession: home.possession || "",
            featured: home.featured === true,
            tag: home.tag || "",
            image: home.image || "",
            image_alt: home.imageText || "",
            description: home.description || "",
            amenities: home.highlights || [],
            is_published: true,
            sort_order: index + 1
        };
    });
}

function blogRows() {
    return contentStore.DEFAULTS.blogs.map(function (post, index) {
        return {
            slug: post.slug,
            title: post.title,
            category: post.category,
            read_minutes: post.readMinutes,
            published_on: post.publishedOn,
            author: post.author,
            image: post.image,
            image_alt: post.imageAlt,
            excerpt: post.excerpt,
            intro: post.intro,
            sections: [],
            content: sectionsToBlocks(post.sections),
            takeaways: post.takeaways || [],
            tags: [],
            is_published: true,
            sort_order: index + 1
        };
    });
}

function faqRows() {
    return contentStore.DEFAULTS.faq.map(function (entry, index) {
        return {
            faq_key: String(entry.id).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
            topic: entry.topic || "general",
            questions: entry.questions || [],
            answer: entry.answer || "",
            action: entry.action || "",
            form: entry.form || "",
            is_active: true,
            sort_order: index + 1
        };
    });
}

const PARTS = {
    properties: { table: "properties", key: "slug", rows: propertyRows },
    blogs: { table: "blogs", key: "slug", rows: blogRows },
    faqs: { table: "faqs", key: "faq_key", rows: faqRows }
};

// parts: ["properties", "blogs", "faqs"]. admin may be null (command line).
async function importContent(admin, parts) {
    const report = {};
    for (const part of parts) {
        const settings = PARTS[part];
        if (!settings) {
            throw new AppError(400, "Unknown part to import: " + part, "invalid_input");
        }
        const rows = settings.rows();
        const result = await db().from(settings.table)
            .upsert(rows, { onConflict: settings.key, ignoreDuplicates: true })
            .select(settings.key);
        if (result.error) {
            throw failed("import the " + part, result.error);
        }
        report[part] = { inFile: rows.length, added: result.data.length, skipped: rows.length - result.data.length };
    }
    if (admin) {
        await afterChange(admin, "import", "content", parts.join(","), "Imported website files into the database: " + JSON.stringify(report));
    } else {
        await contentStore.refresh();
    }
    return report;
}

module.exports = {
    PARTS: Object.keys(PARTS),
    importContent: importContent
};
