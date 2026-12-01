/* =====================================================================
   ADMIN: PROPERTIES (backend/services/admin/properties.admin.js)
   Add, edit, delete and list the homes in the "properties" table.
   Every change refreshes the website straight away (common.afterChange).
   ===================================================================== */
const validate = require("../../utils/validate.js");
const { priceInLakh, STATUSES } = require("../property.service.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");

// "4200" -> "4,200 sq.ft."
function sizeText(sqft) {
    return Number(sqft).toLocaleString("en-IN") + " sq.ft.";
}

// "4,200 sq.ft." -> 4200
function sqftFromText(textValue) {
    const match = String(textValue || "").replace(/,/g, "").match(/([0-9]+(\.[0-9]+)?)/);
    if (!match) {
        return null;
    }
    return Math.round(Number(match[1]));
}

/* Checks everything the form sends and returns a clean database row.
   Unknown fields are ignored. */
async function cleanProperty(input) {
    const row = {};
    row.name = validate.text(input.name, "Property name", 120, true);
    row.slug = validate.slug(input.slug, "Web address (slug)", false) || validate.makeSlug(row.name);
    row.location = validate.text(input.location, "Location", 120, true);
    row.area = validate.slug(input.area, "Area code", false) || validate.makeSlug(row.location.split(",").pop());
    row.category_slug = validate.slug(input.categorySlug, "Property type", true);

    // The category must exist (Properties > Categories)
    const category = await db().from("property_categories").select("slug, name").eq("slug", row.category_slug).maybeSingle();
    if (category.error) {
        throw failed("check the property type", category.error);
    }
    if (!category.data) {
        validate.fail("Property type", "choose a type from the list.");
    }

    row.type_label = validate.text(input.typeLabel, "Type label", 80, false) || category.data.name;
    row.bedrooms = validate.integer(input.bedrooms, "Bedrooms (BHK)", 0, 20, 0);
    row.bathrooms = validate.integer(input.bathrooms, "Bathrooms", 0, 20, 0);
    row.size_sqft = validate.integer(input.sizeSqft, "Square feet", 0, 1000000, null);
    row.size = validate.text(input.size, "Size text", 40, false);
    if (!row.size && row.size_sqft) {
        row.size = sizeText(row.size_sqft);
    }
    if (row.size_sqft === null && row.size) {
        row.size_sqft = sqftFromText(row.size);
    }

    row.price = validate.text(input.price, "Price", 40, true);
    row.price_lakh = validate.decimal(input.priceLakh, "Price in lakh", 0, 10000000);
    if (row.price_lakh === null) {
        row.price_lakh = priceInLakh(row.price);
    }
    row.status = validate.oneOf(input.status, "Availability", STATUSES, "Ready to move");
    row.possession = validate.text(input.possession, "Possession", 40, false);
    row.featured = validate.boolean(input.featured);
    row.tag = validate.text(input.tag, "Photo label", 40, false);

    row.image = validate.image(input.image, "Main photo");
    row.image_alt = validate.text(input.imageAlt, "Main photo description (alt text)", 200, false);
    if (row.image && !row.image_alt) {
        validate.fail("Main photo description (alt text)", "please describe the photo for visitors who cannot see it.");
    }

    // More photos: [{ url, alt }]
    row.gallery = [];
    const gallery = Array.isArray(input.gallery) ? input.gallery : [];
    if (gallery.length > 20) {
        validate.fail("Photo gallery", "please use 20 photos or fewer.");
    }
    gallery.forEach(function (photo, index) {
        const url = validate.image(photo && photo.url, "Gallery photo " + (index + 1));
        if (url) {
            row.gallery.push({ url: url, alt: validate.text(photo.alt, "Gallery photo " + (index + 1) + " description", 200, false) || row.name });
        }
    });

    row.description = validate.text(input.description, "Description", 4000, false);
    row.amenities = validate.textList(input.amenities, "Amenities", 40, 80);

    // Specifications: [{ label, value }] e.g. Facing: East
    row.specifications = [];
    const specs = Array.isArray(input.specifications) ? input.specifications : [];
    if (specs.length > 30) {
        validate.fail("Specifications", "please use 30 rows or fewer.");
    }
    specs.forEach(function (spec, index) {
        const label = validate.text(spec && spec.label, "Specification " + (index + 1) + " name", 60, false);
        const value = validate.text(spec && spec.value, "Specification " + (index + 1) + " value", 200, false);
        if (label && value) {
            row.specifications.push({ label: label, value: value });
        }
    });

    row.is_published = validate.boolean(input.isPublished);
    row.sort_order = validate.integer(input.sortOrder, "Order", 0, 100000, 0);
    row.seo_title = validate.text(input.seoTitle, "SEO title", 120, false);
    row.seo_description = validate.text(input.seoDescription, "Meta description", 320, false);
    row.og_image = validate.image(input.ogImage, "Social share image");
    row.noindex = validate.boolean(input.noindex);
    return row;
}

// The admin form uses camelCase names
function toForm(row) {
    return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        location: row.location,
        area: row.area,
        categorySlug: row.category_slug,
        typeLabel: row.type_label,
        bedrooms: row.bedrooms,
        bathrooms: row.bathrooms,
        size: row.size,
        sizeSqft: row.size_sqft,
        price: row.price,
        priceLakh: row.price_lakh,
        status: row.status,
        possession: row.possession,
        featured: row.featured,
        tag: row.tag,
        image: row.image,
        imageAlt: row.image_alt,
        gallery: row.gallery || [],
        description: row.description,
        amenities: row.amenities || [],
        specifications: row.specifications || [],
        isPublished: row.is_published,
        sortOrder: row.sort_order,
        seoTitle: row.seo_title,
        seoDescription: row.seo_description,
        ogImage: row.og_image,
        noindex: row.noindex,
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
}

/* ?search=&category=&status=&published=yes|no&featured=yes&sort=newest|name|price&page= */
async function list(query) {
    const page = validate.paging(query, 20);
    let request = db().from("properties")
        .select("id, slug, name, location, area, category_slug, bedrooms, price, price_lakh, status, featured, is_published, image, sort_order, updated_at", { count: "exact" });

    const term = validate.searchTerm(query.search);
    if (term) {
        request = request.or("name.ilike.%" + term + "%,location.ilike.%" + term + "%,slug.ilike.%" + term + "%");
    }
    if (query.category) {
        request = request.eq("category_slug", validate.slug(query.category, "Category", false));
    }
    if (query.status && STATUSES.indexOf(query.status) !== -1) {
        request = request.eq("status", query.status);
    }
    if (query.published === "yes") {
        request = request.eq("is_published", true);
    } else if (query.published === "no") {
        request = request.eq("is_published", false);
    }
    if (query.featured === "yes") {
        request = request.eq("featured", true);
    }

    if (query.sort === "name") {
        request = request.order("name");
    } else if (query.sort === "price") {
        request = request.order("price_lakh", { ascending: false, nullsFirst: false });
    } else if (query.sort === "order") {
        request = request.order("sort_order").order("created_at");
    } else {
        request = request.order("updated_at", { ascending: false });
    }

    const result = await request.range(page.offset, page.offset + page.limit - 1);
    if (result.error) {
        throw failed("list the properties", result.error);
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

async function get(id) {
    const result = await db().from("properties").select("*").eq("id", checkId(id)).maybeSingle();
    if (result.error) {
        throw failed("read the property", result.error);
    }
    return toForm(mustExist(result.data, "Property"));
}

async function create(admin, input) {
    const row = await cleanProperty(input);
    row.created_by = admin.user_id;
    row.updated_by = admin.user_id;
    const result = await db().from("properties").insert([row]).select("*").single();
    if (result.error) {
        throw failed("add the property", result.error);
    }
    await afterChange(admin, "create", "property", result.data.id, "Added property \"" + row.name + "\"");
    return toForm(result.data);
}

async function update(admin, id, input) {
    const row = await cleanProperty(input);
    row.updated_by = admin.user_id;
    const result = await db().from("properties").update(row).eq("id", checkId(id)).select("*").maybeSingle();
    if (result.error) {
        throw failed("save the property", result.error);
    }
    mustExist(result.data, "Property");
    await afterChange(admin, "update", "property", id, "Updated property \"" + row.name + "\"");
    return toForm(result.data);
}

async function remove(admin, id) {
    const result = await db().from("properties").delete().eq("id", checkId(id)).select("id, name").maybeSingle();
    if (result.error) {
        throw failed("delete the property", result.error);
    }
    mustExist(result.data, "Property");
    await afterChange(admin, "delete", "property", id, "Deleted property \"" + result.data.name + "\"");
}

// The unsaved form, turned into the website shape (for "Preview")
async function preview(input) {
    const row = await cleanProperty(input);
    return require("../content-store.service.js").propertyFromRow(row, 0);
}

module.exports = {
    list: list,
    get: get,
    create: create,
    update: update,
    remove: remove,
    preview: preview,
    sqftFromText: sqftFromText
};
