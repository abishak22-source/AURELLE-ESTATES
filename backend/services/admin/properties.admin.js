/* =====================================================================
   ADMIN: PROPERTIES (backend/services/admin/properties.admin.js)
   Add, edit, delete and list the homes in the "properties" table.
   Every change refreshes the website straight away (common.afterChange).
   ===================================================================== */
const validate = require("../../utils/validate.js");
const { priceInLakh, STATUSES } = require("../property.service.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");
const AppError = require("../../utils/app-error.js");

// The status of one unit (flat / villa / plot) in a project
const UNIT_STATUSES = ["Available", "Booked", "Sold"];

// Rooms / photo groups on the property page (gallery photo "category" and
// room_details "room"): exterior & elevation, entrance & foyer, living room,
// dining room, master bedroom, other bedrooms, modular kitchen, bathrooms,
// wardrobes & dressing, staircase, balcony & terrace, garden & pool, other spaces
const PHOTO_CATEGORIES = ["exterior", "entrance", "living", "lounge", "dining", "master", "bedrooms", "kitchen", "bathrooms",
    "wardrobes", "staircase", "office", "utility", "balcony", "garden", "pool", "other"];

// What a photo is: a real photograph or a 3D render (renders are labelled on the website)
const PHOTO_KINDS = ["photo", "render"];

// Kinds of price rows (the website groups them)
const PRICE_TYPES = ["base", "additional", "registration", "maintenance", "other"];

// Interior specification groups (interior_specs "category")
const INTERIOR_CATEGORIES = ["flooring", "ceiling", "kitchen", "bathrooms", "doors", "electrical", "wardrobes", "other"];

// Nearby place types (the same keys as JS/nearby-data.js)
const NEARBY_TYPES = ["parks", "schools", "hospitals", "airport", "rail", "metro", "bus", "roads", "it", "business", "shopping", "food"];

// Kinds of downloadable documents
const DOCUMENT_KINDS = ["brochure", "floor_plan", "approval", "price_list", "other"];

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

    // More photos: [{ url, alt, category, reference, credit, source, license }]
    row.gallery = [];
    const gallery = Array.isArray(input.gallery) ? input.gallery : [];
    if (gallery.length > 80) {
        validate.fail("Photo gallery", "please use 80 photos or fewer.");
    }
    gallery.forEach(function (photo, index) {
        const url = validate.image(photo && photo.url, "Gallery photo " + (index + 1));
        if (url) {
            const cleanPhoto = { url: url, alt: validate.text(photo.alt, "Gallery photo " + (index + 1) + " description", 200, false) || row.name };
            // The photo group (Exterior, Bedrooms...). Empty = no group.
            const category = validate.oneOf(photo.category, "Gallery photo " + (index + 1) + " group", PHOTO_CATEGORIES, "");
            if (category) {
                cleanPhoto.category = category;
            }
            // A reference (stock) image is labelled on the website: "not this home"
            if (validate.boolean(photo.reference)) {
                cleanPhoto.reference = true;
            }
            const credit = validate.text(photo.credit, "Gallery photo " + (index + 1) + " credit", 160, false);
            if (credit) {
                cleanPhoto.credit = credit;
            }
            const source = validate.link(photo.source, "Gallery photo " + (index + 1) + " source link", false);
            if (source) {
                cleanPhoto.source = source;
            }
            const license = validate.text(photo.license, "Gallery photo " + (index + 1) + " licence", 80, false);
            if (license) {
                cleanPhoto.license = license;
            }
            // Short label shown to visitors, e.g. "Front elevation", "Bedroom 2"
            const title = validate.text(photo.title, "Gallery photo " + (index + 1) + " title", 80, false);
            if (title) {
                cleanPhoto.title = title;
            }
            // A 3D render is labelled as a render on the website
            if (validate.oneOf(photo.kind, "Gallery photo " + (index + 1) + " kind", PHOTO_KINDS, "photo") === "render") {
                cleanPhoto.kind = "render";
            }
            // The room (space) this photo belongs to; checked against the spaces below
            const space = validate.text(photo.space, "Gallery photo " + (index + 1) + " room", 60, false);
            if (space) {
                cleanPhoto.space = space;
            }
            row.gallery.push(cleanPhoto);
        }
    });

    // Full address, balconies and land area (shown on the property page)
    row.address = validate.text(input.address, "Full address", 300, false);
    row.balconies = validate.integer(input.balconies, "Balconies", 0, 20, null);
    row.land_area = validate.text(input.landArea, "Land / plot area", 60, false);

    // Interior specifications: [{ category, points: [...] }], one group per category
    row.interior_specs = [];
    let interior = [];
    if (Array.isArray(input.interiorSpecs)) {
        interior = input.interiorSpecs;
    }
    interior.forEach(function (group) {
        const item = group || {};
        const category = validate.oneOf(item.category, "Interior specification group", INTERIOR_CATEGORIES, "");
        if (!category) {
            return;
        }
        const points = validate.textList(item.points, "Interior specifications (" + category + ")", 20, 200);
        const already = row.interior_specs.some(function (saved) { return saved.category === category; });
        if (points.length > 0 && !already) {
            row.interior_specs.push({ category: category, points: points });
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

    // Spaces: the home's rooms and areas, each with its own title, description
    // and specifications, e.g. Bedroom 2. Photos point to a space by its id.
    row.spaces = [];
    let spaceInput = [];
    if (Array.isArray(input.spaces)) {
        spaceInput = input.spaces;
    }
    if (spaceInput.length > 40) {
        validate.fail("Rooms", "please use 40 rooms or fewer.");
    }
    const usedSpaceIds = {};
    spaceInput.forEach(function (space, index) {
        const item = space || {};
        const label = "Room " + (index + 1);
        const title = validate.text(item.title, label + " name", 80, false);
        const description = validate.text(item.description, label + " description", 600, false);
        const specs = validate.textList(item.specs, label + " specifications", 20, 200);
        if (!title && !description && specs.length === 0) {
            return;   // an empty row is skipped
        }
        if (!title) {
            validate.fail(label, "please give the room a name, e.g. Bedroom 2.");
        }
        // The id stays the same when the room is renamed (photos keep pointing to it)
        let id = validate.slug(item.id, label + " id", false) || validate.makeSlug(title) || "room";
        let unique = id;
        let counter = 2;
        while (usedSpaceIds[unique]) {
            unique = id + "-" + counter;
            counter = counter + 1;
        }
        usedSpaceIds[unique] = true;
        row.spaces.push({
            id: unique,
            type: validate.oneOf(item.type, label + " type", PHOTO_CATEGORIES, "other"),
            title: title,
            description: description,
            specs: specs
        });
    });
    // A photo may only point to a room of THIS home
    row.gallery.forEach(function (photo) {
        if (photo.space && !usedSpaceIds[photo.space]) {
            delete photo.space;
        }
    });

    // Payment plans: [{ title, details }]
    row.payment_plans = [];
    let planInput = [];
    if (Array.isArray(input.paymentPlans)) {
        planInput = input.paymentPlans;
    }
    if (planInput.length > 10) {
        validate.fail("Payment plans", "please use 10 plans or fewer.");
    }
    planInput.forEach(function (plan, index) {
        const item = plan || {};
        const title = validate.text(item.title, "Payment plan " + (index + 1) + " name", 80, false);
        const details = validate.text(item.details, "Payment plan " + (index + 1) + " details", 400, false);
        if (!title && !details) {
            return;
        }
        if (!title) {
            validate.fail("Payment plan " + (index + 1), "please give the plan a name.");
        }
        row.payment_plans.push({ title: title, details: details });
    });

    // Exact map position (optional; both or neither)
    row.latitude = validate.decimal(input.latitude, "Latitude", -90, 90);
    row.longitude = validate.decimal(input.longitude, "Longitude", -180, 180);
    if ((row.latitude === null) !== (row.longitude === null)) {
        validate.fail("Map position", "please fill in both latitude and longitude, or leave both empty.");
    }

    // true = the main photo is a reference image (labelled on the website)
    row.image_reference = validate.boolean(input.imageReference);

    // Room details: [{ room, points: [...] }] - specifications shown with each room's photos
    row.room_details = [];
    let roomInput = [];
    if (Array.isArray(input.roomDetails)) {
        roomInput = input.roomDetails;
    }
    roomInput.forEach(function (room) {
        const item = room || {};
        const key = validate.oneOf(item.room, "Room", PHOTO_CATEGORIES, "");
        if (!key) {
            return;
        }
        const points = validate.textList(item.points, "Room details (" + key + ")", 20, 200);
        const already = row.room_details.some(function (saved) { return saved.room === key; });
        if (points.length > 0 && !already) {
            row.room_details.push({ room: key, points: points });
        }
    });

    // Nearby places with distance: [{ type, name, distance }]
    row.nearby_places = [];
    let nearbyInput = [];
    if (Array.isArray(input.nearbyPlaces)) {
        nearbyInput = input.nearbyPlaces;
    }
    if (nearbyInput.length > 60) {
        validate.fail("Nearby places", "please use 60 places or fewer.");
    }
    nearbyInput.forEach(function (place, index) {
        const item = place || {};
        const label = "Nearby place " + (index + 1);
        const name = validate.text(item.name, label + " name", 100, false);
        const distance = validate.text(item.distance, label + " distance", 40, false);
        if (!name && !distance) {
            return;   // an empty row is skipped
        }
        if (!name) {
            validate.fail(label, "please enter the place name.");
        }
        row.nearby_places.push({
            type: validate.oneOf(item.type, label + " type", NEARBY_TYPES, "schools"),
            name: name,
            distance: distance
        });
    });

    // RERA number and approvals
    row.rera_number = validate.text(input.reraNumber, "RERA number", 80, false);
    row.approvals = validate.textList(input.approvals, "Approvals", 15, 160);

    // Documents to download: [{ title, kind, url }] (brochure, approvals...)
    row.documents = [];
    let documentInput = [];
    if (Array.isArray(input.documents)) {
        documentInput = input.documents;
    }
    if (documentInput.length > 20) {
        validate.fail("Documents", "please use 20 documents or fewer.");
    }
    documentInput.forEach(function (file, index) {
        const item = file || {};
        const label = "Document " + (index + 1);
        const url = validate.link(item.url, label + " link", false);
        const title = validate.text(item.title, label + " title", 80, false);
        if (!url && !title) {
            return;
        }
        if (!url) {
            validate.fail(label, "please upload the PDF or paste a link.");
        }
        const kind = validate.oneOf(item.kind, label + " kind", DOCUMENT_KINDS, "other");
        row.documents.push({ title: title || "Document " + (index + 1), kind: kind, url: url });
    });

    // Price breakdown: [{ label, value }] e.g. Car parking: Included
    row.price_details = [];
    let priceInput = [];
    if (Array.isArray(input.priceDetails)) {
        priceInput = input.priceDetails;
    }
    if (priceInput.length > 20) {
        validate.fail("Price breakdown", "please use 20 rows or fewer.");
    }
    priceInput.forEach(function (line, index) {
        const item = line || {};
        const label = validate.text(item.label, "Price row " + (index + 1) + " name", 80, false);
        const value = validate.text(item.value, "Price row " + (index + 1) + " amount", 80, false);
        if (label && value) {
            const line = {
                label: label,
                value: value,
                type: validate.oneOf(item.type, "Price row " + (index + 1) + " kind", PRICE_TYPES, "other")
            };
            // An estimate is labelled "Estimate" on the website
            if (validate.boolean(item.estimate)) {
                line.estimate = true;
            }
            row.price_details.push(line);
        }
    });

    // Floor plans: [{ url, title, alt }] - drawings, kept apart from the photo gallery
    row.floor_plans = [];
    let plans = [];
    if (Array.isArray(input.floorPlans)) {
        plans = input.floorPlans;
    }
    if (plans.length > 20) {
        validate.fail("Floor plans", "please use 20 floor plans or fewer.");
    }
    plans.forEach(function (plan, index) {
        const label = "Floor plan " + (index + 1);
        const url = validate.image(plan && plan.url, label);
        if (!url) {
            return;   // a row without an image is skipped
        }
        const title = validate.text(plan.title, label + " title", 80, false) || label;
        const alt = validate.text(plan.alt, label + " description", 200, false) || row.name + " " + title.toLowerCase();
        const cleanPlan = { url: url, title: title, alt: alt };

        // Room sizes: [{ name, size }] e.g. Living room - 18 ft x 14 ft
        let rooms = [];
        if (Array.isArray(plan.rooms)) {
            rooms = plan.rooms;
        }
        if (rooms.length > 30) {
            validate.fail(label, "please list 30 rooms or fewer.");
        }
        const cleanRooms = [];
        rooms.forEach(function (room, roomIndex) {
            const roomLabel = label + " room " + (roomIndex + 1);
            const name = validate.text(room && room.name, roomLabel + " name", 60, false);
            const size = validate.text(room && room.size, roomLabel + " size", 60, false);
            if (name) {
                cleanRooms.push({ name: name, size: size });
            }
        });
        if (cleanRooms.length > 0) {
            cleanPlan.rooms = cleanRooms;
        }

        // A document to download (e.g. a PDF): a link to this website or https://
        const documentLink = validate.link(plan.document, label + " document link", false);
        if (documentLink) {
            cleanPlan.document = documentLink;
        }
        row.floor_plans.push(cleanPlan);
    });

    // Units: [{ unit, floor, bhk, area, price, status }] - one row per flat / villa / plot
    row.units = [];
    let units = [];
    if (Array.isArray(input.units)) {
        units = input.units;
    }
    if (units.length > 300) {
        validate.fail("Units", "please use 300 units or fewer.");
    }
    const seenUnits = {};
    units.forEach(function (unit, index) {
        const label = "Unit row " + (index + 1);
        const item = unit || {};
        const unitNumber = validate.text(item.unit, label + " unit number", 30, false);
        const floor = validate.text(item.floor, label + " floor", 30, false);
        const area = validate.text(item.area, label + " area", 40, false);
        const price = validate.text(item.price, label + " price", 40, false);
        // A completely empty row is skipped
        if (!unitNumber && !floor && !area && !price && (item.bhk === "" || item.bhk === null || item.bhk === undefined)) {
            return;
        }
        if (!unitNumber) {
            validate.fail(label, "please enter the unit number (e.g. A-101).");
        }
        const key = unitNumber.toLowerCase();
        if (seenUnits[key]) {
            validate.fail(label, "unit \"" + unitNumber + "\" is listed twice.");
        }
        seenUnits[key] = true;
        row.units.push({
            unit: unitNumber,
            floor: floor,
            bhk: validate.integer(item.bhk, label + " BHK", 0, 20, null),
            area: area,
            price: price,
            status: validate.oneOf(item.status, label + " status", UNIT_STATUSES, "Available")
        });
    });

    // Units and documents now live in their own tables (property_units,
    // property_documents - see property-records.admin.js). The edit form no
    // longer sends them, so the old list columns are left as they are.
    if (!Array.isArray(input.units)) {
        delete row.units;
    }
    if (!Array.isArray(input.documents)) {
        delete row.documents;
    }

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
        floorPlans: row.floor_plans || [],
        units: row.units || [],
        address: row.address || "",
        balconies: row.balconies,
        landArea: row.land_area || "",
        interiorSpecs: row.interior_specs || [],
        roomDetails: row.room_details || [],
        nearbyPlaces: row.nearby_places || [],
        reraNumber: row.rera_number || "",
        approvals: row.approvals || [],
        documents: row.documents || [],
        priceDetails: row.price_details || [],
        spaces: row.spaces || [],
        paymentPlans: row.payment_plans || [],
        latitude: row.latitude,
        longitude: row.longitude,
        imageReference: row.image_reference === true,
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

/* ---------- SAVING BEFORE THE NEWER SQL FILES ARE RUN ----------
   Newer columns, and the SQL file that adds each one. If a file has NOT
   been run yet, Supabase says the column is missing. Then:
     - an EMPTY new field is simply left out and the home saves as before,
     - a FILLED new field gets a clear "run the SQL" message, so nothing
       the admin typed is lost without warning. */
const NEW_COLUMNS = {
    floor_plans: "property_floor_plans_units.sql",
    units: "property_floor_plans_units.sql",
    address: "property_details_upgrade.sql",
    balconies: "property_details_upgrade.sql",
    land_area: "property_details_upgrade.sql",
    interior_specs: "property_details_upgrade.sql",
    room_details: "property_complete_details.sql",
    nearby_places: "property_complete_details.sql",
    rera_number: "property_complete_details.sql",
    approvals: "property_complete_details.sql",
    documents: "property_complete_details.sql",
    price_details: "property_complete_details.sql",
    spaces: "property_experience.sql",
    payment_plans: "property_experience.sql",
    latitude: "property_experience.sql",
    longitude: "property_experience.sql",
    image_reference: "property_experience.sql"
};

// Which new column does this error say is missing? ("" = none of them)
function missingNewColumn(error) {
    const message = String((error && error.message) || "");
    const isMissing = (error && error.code === "PGRST204") || message.indexOf("schema cache") !== -1 || message.indexOf("does not exist") !== -1;
    if (!isMissing) {
        return "";
    }
    let found = "";
    Object.keys(NEW_COLUMNS).forEach(function (column) {
        if (!found && message.indexOf("'" + column + "'") !== -1) {
            found = column;
        }
    });
    if (!found) {
        Object.keys(NEW_COLUMNS).forEach(function (column) {
            if (!found && message.indexOf(column) !== -1) {
                found = column;
            }
        });
    }
    return found;
}

// True when the admin filled in this field
function hasValue(value) {
    if (Array.isArray(value)) {
        return value.length > 0;
    }
    if (value === false) {
        return false;   // a box that was not ticked
    }
    return value !== null && value !== undefined && value !== "";
}

// write(row) must return the Supabase request for that row
async function saveRow(row, write) {
    const data = Object.assign({}, row);
    let result = await write(data);
    // Supabase names one missing column at a time, so try once per new column
    const maxTries = Object.keys(NEW_COLUMNS).length;
    for (let tries = 0; tries < maxTries && result.error; tries++) {
        const column = missingNewColumn(result.error);
        if (!column || !(column in data)) {
            break;
        }
        if (hasValue(data[column])) {
            throw new AppError(503, "This needs a database update first: run backend/supabase/" + NEW_COLUMNS[column] +
                " in the Supabase SQL Editor (see README), then save again.", "table_missing");
        }
        delete data[column];
        result = await write(data);
    }
    return result;
}

async function create(admin, input) {
    const row = await cleanProperty(input);
    row.created_by = admin.user_id;
    row.updated_by = admin.user_id;
    const result = await saveRow(row, function (data) {
        return db().from("properties").insert([data]).select("*").single();
    });
    if (result.error) {
        throw failed("add the property", result.error);
    }
    await afterChange(admin, "create", "property", result.data.id, "Added property \"" + row.name + "\"");
    return toForm(result.data);
}

async function update(admin, id, input) {
    const row = await cleanProperty(input);
    row.updated_by = admin.user_id;
    const cleanId = checkId(id);
    const result = await saveRow(row, function (data) {
        return db().from("properties").update(data).eq("id", cleanId).select("*").maybeSingle();
    });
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
        // Bookings / sales keep their property (sales history is never lost)
        if (result.error.code === "23503") {
            throw new AppError(409, "This property has bookings or sales records, so it cannot be deleted. Unpublish it instead (untick \"Published\"), or delete its bookings first.", "in_use");
        }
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

/* ---------- REFERENCE PHOTOS FOR ONE HOME ----------
   Stock photos collected for a home live in IMAGES/properties/<slug>/ with a
   manifest.json (category, alt text, credit, licence). The admin form shows
   an "Add reference photos" button; the admin reviews them and saves.
   Only files that really exist in that folder are returned. */
const fs = require("fs");
const path = require("path");
const IMAGES_FOLDER = path.join(__dirname, "..", "..", "..", "IMAGES");

// "render" when the manifest says so; otherwise "photo"
function kindOf(photo) {
    if (photo.kind === "render") {
        return "render";
    }
    return "photo";
}

function referencePhotos(slug) {
    const cleanSlug = validate.slug(slug, "Web address (slug)", true);
    const folder = path.join(IMAGES_FOLDER, "properties", cleanSlug);
    let manifest = null;
    try {
        manifest = JSON.parse(fs.readFileSync(path.join(folder, "manifest.json"), "utf8"));
    } catch (error) {
        return [];   // no folder or no manifest: no reference photos
    }
    const photos = [];
    const list = Array.isArray(manifest && manifest.photos) ? manifest.photos : [];
    list.forEach(function (photo) {
        const file = String((photo && photo.file) || "");
        // Only "properties/<this slug>/[<room folder>/]<name>.<image type>" - never another home
        const expected = "properties/" + cleanSlug + "/";
        const name = file.slice(expected.length);
        if (file.indexOf(expected) !== 0 || !/^([a-z0-9-]+\/)?[A-Za-z0-9._-]+\.(webp|jpe?g|png|avif)$/i.test(name)) {
            return;
        }
        if (!fs.existsSync(path.join(folder, name))) {
            return;
        }
        let category = String(photo.category || "");
        if (PHOTO_CATEGORIES.indexOf(category) === -1) {
            category = "other";
        }
        photos.push({
            url: file,
            alt: String(photo.alt || "").slice(0, 200),
            category: category,
            reference: true,
            credit: String(photo.credit || "").slice(0, 160),
            source: String(photo.source || "").slice(0, 500),
            license: String(photo.license || "").slice(0, 80),
            title: String(photo.title || "").slice(0, 80),
            kind: kindOf(photo)
        });
    });
    return photos;
}

module.exports = {
    referencePhotos: referencePhotos,
    list: list,
    get: get,
    create: create,
    update: update,
    remove: remove,
    preview: preview,
    sqftFromText: sqftFromText
};
