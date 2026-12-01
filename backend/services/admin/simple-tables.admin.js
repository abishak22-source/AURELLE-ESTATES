/* =====================================================================
   ADMIN: SMALL TABLES (backend/services/admin/simple-tables.admin.js)
   The same add / edit / delete / list for four small tables:
      property-categories   property types (apartment, villa...)
      blog-categories       blog categories (Design, Interiors...)
      faqs                  chatbot questions and answers
      testimonials          customer reviews on the home page
   Each table has a "clean" function that checks the form values.
   ===================================================================== */
const validate = require("../../utils/validate.js");
const AppError = require("../../utils/app-error.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");

const FAQ_ACTIONS = ["", "overview", "locations", "prices", "amenities", "offers", "parking", "status_ready", "status_construction"];

const TABLES = {
    "property-categories": {
        table: "property_categories",
        label: "Property category",
        order: [["sort_order", true], ["name", true]],
        search: ["name", "slug"],
        title: function (row) { return row.name; },
        clean: function (input) {
            const name = validate.text(input.name, "Name", 60, true);
            return {
                name: name,
                slug: validate.slug(input.slug, "Search code (slug)", false) || validate.makeSlug(name),
                description: validate.text(input.description, "Description", 300, false),
                sort_order: validate.integer(input.sortOrder, "Order", 0, 10000, 0)
            };
        }
    },
    "blog-categories": {
        table: "blog_categories",
        label: "Blog category",
        order: [["sort_order", true], ["name", true]],
        search: ["name"],
        title: function (row) { return row.name; },
        clean: function (input) {
            return {
                name: validate.text(input.name, "Name", 60, true),
                sort_order: validate.integer(input.sortOrder, "Order", 0, 10000, 0)
            };
        }
    },
    faqs: {
        table: "faqs",
        label: "FAQ",
        order: [["sort_order", true], ["created_at", true]],
        search: ["answer", "topic", "faq_key"],
        title: function (row) { return (row.questions && row.questions[0]) || row.faq_key; },
        clean: function (input) {
            const questions = validate.textList(input.questions, "Questions", 25, 300);
            if (questions.length === 0) {
                validate.fail("Questions", "add at least one way a visitor may ask this.");
            }
            const action = validate.oneOf(input.action || "", "Special answer", FAQ_ACTIONS, "");
            const answer = validate.text(input.answer, "Answer", 3000, action === "");
            return {
                faq_key: validate.slug(input.faqKey, "Short name", false) || validate.makeSlug(questions[0]).slice(0, 60),
                topic: validate.text(input.topic, "Topic", 40, false) || "general",
                questions: questions,
                answer: answer,
                action: action,
                form: validate.oneOf(input.form || "", "Show form", ["", "enquiry", "site_visit"], ""),
                is_active: validate.boolean(input.isActive),
                sort_order: validate.integer(input.sortOrder, "Order", 0, 10000, 0)
            };
        }
    },
    testimonials: {
        table: "testimonials",
        label: "Testimonial",
        order: [["sort_order", true], ["created_at", false]],
        search: ["name", "place", "text"],
        title: function (row) { return row.name; },
        clean: function (input) {
            return {
                name: validate.text(input.name, "Customer name", 80, true),
                place: validate.text(input.place, "Place", 80, false),
                rating: validate.integer(input.rating, "Rating", 1, 5, 5),
                text: validate.text(input.text, "Review", 1200, true),
                photo: validate.image(input.photo, "Photo"),
                is_published: validate.boolean(input.isPublished),
                sort_order: validate.integer(input.sortOrder, "Order", 0, 10000, 0)
            };
        }
    }
};

function settingsFor(kind) {
    const settings = TABLES[kind];
    if (!settings) {
        throw new AppError(404, "Not found.", "not_found");
    }
    return settings;
}

async function list(kind, query) {
    const settings = settingsFor(kind);
    const page = validate.paging(query, 50);
    let request = db().from(settings.table).select("*", { count: "exact" });
    const term = validate.searchTerm(query.search);
    if (term) {
        request = request.or(settings.search.map(function (column) { return column + ".ilike.%" + term + "%"; }).join(","));
    }
    settings.order.forEach(function (pair) {
        request = request.order(pair[0], { ascending: pair[1] });
    });
    const result = await request.range(page.offset, page.offset + page.limit - 1);
    if (result.error) {
        throw failed("list the " + settings.label.toLowerCase() + "s", result.error);
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

async function create(kind, admin, input) {
    const settings = settingsFor(kind);
    const row = settings.clean(input);
    const result = await db().from(settings.table).insert([row]).select("*").single();
    if (result.error) {
        throw failed("add the " + settings.label.toLowerCase(), result.error);
    }
    await afterChange(admin, "create", kind, result.data.id, "Added " + settings.label.toLowerCase() + " \"" + settings.title(result.data) + "\"");
    return result.data;
}

async function update(kind, admin, id, input) {
    const settings = settingsFor(kind);
    const row = settings.clean(input);

    // Renaming a blog category also renames it on every blog that uses it
    let oldName = null;
    if (kind === "blog-categories") {
        const before = await db().from("blog_categories").select("name").eq("id", checkId(id)).maybeSingle();
        if (before.data) {
            oldName = before.data.name;
        }
    }

    const result = await db().from(settings.table).update(row).eq("id", checkId(id)).select("*").maybeSingle();
    if (result.error) {
        throw failed("save the " + settings.label.toLowerCase(), result.error);
    }
    mustExist(result.data, settings.label);
    if (oldName && oldName !== row.name) {
        const moved = await db().from("blogs").update({ category: row.name }).eq("category", oldName);
        if (moved.error) {
            throw failed("rename the category on the blogs", moved.error);
        }
    }
    await afterChange(admin, "update", kind, id, "Updated " + settings.label.toLowerCase() + " \"" + settings.title(result.data) + "\"");
    return result.data;
}

async function remove(kind, admin, id) {
    const settings = settingsFor(kind);

    // A blog category in use cannot be deleted (it would leave blogs without one)
    if (kind === "blog-categories") {
        const category = await db().from("blog_categories").select("name").eq("id", checkId(id)).maybeSingle();
        if (category.data) {
            const used = await db().from("blogs").select("id", { count: "exact", head: true }).eq("category", category.data.name);
            if (used.count > 0) {
                throw new AppError(400, "This category is used by " + used.count + " blog(s). Move them to another category first.", "in_use");
            }
        }
    }

    const result = await db().from(settings.table).delete().eq("id", checkId(id)).select("*").maybeSingle();
    if (result.error) {
        if (result.error.code === "23503") {
            throw new AppError(400, "This " + settings.label.toLowerCase() + " is still used by some properties. Change them first.", "in_use");
        }
        throw failed("delete the " + settings.label.toLowerCase(), result.error);
    }
    mustExist(result.data, settings.label);
    await afterChange(admin, "delete", kind, id, "Deleted " + settings.label.toLowerCase() + " \"" + settings.title(result.data) + "\"");
}

module.exports = {
    KINDS: Object.keys(TABLES),
    FAQ_ACTIONS: FAQ_ACTIONS,
    list: list,
    create: create,
    update: update,
    remove: remove
};
