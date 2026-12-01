/* =====================================================================
   ADMIN: BLOGS (backend/services/admin/blogs.admin.js)
   Create, edit, publish/unpublish, delete and list blogs.

   The article body is a list of BLOCKS (the admin editor builds them):
      { type: "heading",    text: "..." }      big heading (H2)
      { type: "subheading", text: "..." }      small heading (H3)
      { type: "paragraph",  text: "..." }
      { type: "list",       items: ["...", "..."], ordered: false }
      { type: "quote",      text: "..." }
   Inside text you can use:  **bold**   *italic*   [link text](https://...)
   The website turns these into HTML safely (JS/blogs.js), so no HTML
   is ever stored and nobody can add scripts to a blog.
   ===================================================================== */
const validate = require("../../utils/validate.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");

const BLOCK_TYPES = ["heading", "subheading", "paragraph", "list", "quote"];

// Every [text](link) inside a block must be a safe link
function checkLinks(textValue, label) {
    const pattern = /\[([^\]]{1,200})\]\(([^)\s]{1,500})\)/g;
    let match = pattern.exec(textValue);
    while (match) {
        validate.link(match[2], label + " (link \"" + match[1] + "\")", true);
        match = pattern.exec(textValue);
    }
}

function cleanBlocks(value) {
    if (!Array.isArray(value)) {
        return [];
    }
    if (value.length > 300) {
        validate.fail("Content", "please use 300 blocks or fewer.");
    }
    const blocks = [];
    value.forEach(function (block, index) {
        const label = "Content block " + (index + 1);
        if (!block || BLOCK_TYPES.indexOf(block.type) === -1) {
            validate.fail(label, "unknown block type.");
        }
        if (block.type === "list") {
            const items = validate.textList(block.items, label, 60, 1500);
            items.forEach(function (item) { checkLinks(item, label); });
            if (items.length > 0) {
                blocks.push({ type: "list", items: items, ordered: validate.boolean(block.ordered) });
            }
        } else {
            const textValue = validate.text(block.text, label, 6000, false);
            checkLinks(textValue, label);
            if (textValue !== "") {
                blocks.push({ type: block.type, text: textValue });
            }
        }
    });
    return blocks;
}

// About 200 words a minute
function readingMinutes(row) {
    let words = (row.intro || "").split(/\s+/).length;
    row.content.forEach(function (block) {
        const textValue = block.type === "list" ? block.items.join(" ") : block.text;
        words += textValue.split(/\s+/).length;
    });
    return Math.max(1, Math.round(words / 200));
}

async function cleanBlog(input) {
    const row = {};
    row.title = validate.text(input.title, "Title", 160, true);
    row.slug = validate.slug(input.slug, "Web address (slug)", false) || validate.makeSlug(row.title);
    row.category = validate.text(input.category, "Category", 60, true);
    row.tags = validate.textList(input.tags, "Tags", 15, 40).map(function (tag) { return tag.toLowerCase(); });
    row.author = validate.text(input.author, "Author", 80, false) || "ABI Estates editorial team";

    const date = validate.text(input.publishedOn, "Publish date", 10, false);
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        validate.fail("Publish date", "use the date picker (year-month-day).");
    }
    row.published_on = date || new Date().toISOString().slice(0, 10);

    row.image = validate.image(input.image, "Cover image");
    row.image_alt = validate.text(input.imageAlt, "Cover image description (alt text)", 200, false);
    if (row.image && !row.image_alt) {
        validate.fail("Cover image description (alt text)", "please describe the photo for visitors who cannot see it.");
    }
    row.excerpt = validate.text(input.excerpt, "Short summary", 400, true);
    row.intro = validate.text(input.intro, "Introduction", 2000, false);
    row.content = cleanBlocks(input.content);
    row.takeaways = validate.textList(input.takeaways, "Key takeaways", 8, 240);
    row.read_minutes = validate.integer(input.readMinutes, "Reading time", 1, 90, null) || readingMinutes(row);

    // The category must be one from Blogs > Categories
    const category = await db().from("blog_categories").select("name").eq("name", row.category).maybeSingle();
    if (category.error) {
        throw failed("check the category", category.error);
    }
    if (!category.data) {
        validate.fail("Category", "choose a category from the list (add new ones under Blogs > Categories).");
    }

    row.is_published = validate.boolean(input.isPublished);
    row.sort_order = validate.integer(input.sortOrder, "Order", 0, 100000, 0);
    row.seo_title = validate.text(input.seoTitle, "SEO title", 120, false);
    row.seo_description = validate.text(input.seoDescription, "Meta description", 320, false);
    row.og_image = validate.image(input.ogImage, "Social share image");
    row.noindex = validate.boolean(input.noindex);
    return row;
}

/* Older blogs (from JS/blogs-data.js) keep their text in "sections".
   The editor works with blocks, so sections are turned into blocks. */
function sectionsToBlocks(sections) {
    const blocks = [];
    (sections || []).forEach(function (section) {
        if (section.heading) {
            blocks.push({ type: "heading", text: section.heading });
        }
        (section.paragraphs || []).forEach(function (paragraph) {
            blocks.push({ type: "paragraph", text: paragraph });
        });
        if (section.points && section.points.length > 0) {
            blocks.push({ type: "list", items: section.points, ordered: false });
        }
    });
    return blocks;
}

function toForm(row) {
    let content = Array.isArray(row.content) ? row.content : [];
    if (content.length === 0) {
        content = sectionsToBlocks(row.sections);
    }
    return {
        id: row.id,
        slug: row.slug,
        title: row.title,
        category: row.category,
        tags: row.tags || [],
        author: row.author,
        publishedOn: row.published_on,
        readMinutes: row.read_minutes,
        image: row.image,
        imageAlt: row.image_alt,
        excerpt: row.excerpt,
        intro: row.intro,
        content: content,
        takeaways: row.takeaways || [],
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

/* ?search=&category=&published=yes|no&tag=&page= */
async function list(query) {
    const page = validate.paging(query, 20);
    let request = db().from("blogs")
        .select("id, slug, title, category, tags, published_on, is_published, image, sort_order, updated_at", { count: "exact" });
    const term = validate.searchTerm(query.search);
    if (term) {
        request = request.or("title.ilike.%" + term + "%,slug.ilike.%" + term + "%,excerpt.ilike.%" + term + "%");
    }
    if (query.category) {
        request = request.eq("category", validate.text(query.category, "Category", 60, false));
    }
    if (query.tag) {
        request = request.contains("tags", [validate.text(query.tag, "Tag", 40, false).toLowerCase()]);
    }
    if (query.published === "yes") {
        request = request.eq("is_published", true);
    } else if (query.published === "no") {
        request = request.eq("is_published", false);
    }
    const result = await request.order("updated_at", { ascending: false }).range(page.offset, page.offset + page.limit - 1);
    if (result.error) {
        throw failed("list the blogs", result.error);
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

async function get(id) {
    const result = await db().from("blogs").select("*").eq("id", checkId(id)).maybeSingle();
    if (result.error) {
        throw failed("read the blog", result.error);
    }
    return toForm(mustExist(result.data, "Blog"));
}

async function create(admin, input) {
    const row = await cleanBlog(input);
    row.sections = [];
    row.created_by = admin.user_id;
    row.updated_by = admin.user_id;
    const result = await db().from("blogs").insert([row]).select("*").single();
    if (result.error) {
        throw failed("create the blog", result.error);
    }
    await afterChange(admin, "create", "blog", result.data.id, "Created blog \"" + row.title + "\"" + (row.is_published ? " (published)" : " (draft)"));
    return toForm(result.data);
}

async function update(admin, id, input) {
    const row = await cleanBlog(input);
    row.sections = [];   // the text now lives in the blocks
    row.updated_by = admin.user_id;
    const result = await db().from("blogs").update(row).eq("id", checkId(id)).select("*").maybeSingle();
    if (result.error) {
        throw failed("save the blog", result.error);
    }
    mustExist(result.data, "Blog");
    await afterChange(admin, "update", "blog", id, "Updated blog \"" + row.title + "\"" + (row.is_published ? " (published)" : " (draft)"));
    return toForm(result.data);
}

// Publish / unpublish without opening the editor
async function setPublished(admin, id, published) {
    const result = await db().from("blogs").update({ is_published: published === true, updated_by: admin.user_id })
        .eq("id", checkId(id)).select("id, title, is_published").maybeSingle();
    if (result.error) {
        throw failed("change the blog", result.error);
    }
    mustExist(result.data, "Blog");
    await afterChange(admin, published ? "publish" : "unpublish", "blog", id,
        (published ? "Published" : "Unpublished") + " blog \"" + result.data.title + "\"");
    return result.data;
}

async function remove(admin, id) {
    const result = await db().from("blogs").delete().eq("id", checkId(id)).select("id, title").maybeSingle();
    if (result.error) {
        throw failed("delete the blog", result.error);
    }
    mustExist(result.data, "Blog");
    await afterChange(admin, "delete", "blog", id, "Deleted blog \"" + result.data.title + "\"");
}

// The unsaved form, turned into the website shape (for "Preview")
async function preview(input) {
    const row = await cleanBlog(input);
    return require("../content-store.service.js").blogFromRow(row);
}

module.exports = {
    list: list,
    get: get,
    create: create,
    update: update,
    setPublished: setPublished,
    remove: remove,
    preview: preview,
    sectionsToBlocks: sectionsToBlocks
};
