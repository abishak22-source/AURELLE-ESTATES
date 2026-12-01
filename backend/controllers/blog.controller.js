/* =====================================================================
   BLOG CONTROLLER (backend/controllers/blog.controller.js)

   GET /api/blogs         every published blog (short version, for cards)
   GET /api/blogs/:slug   one full blog + up to 3 related blogs
   Both answers include "source": "database" (Supabase) or "file"
   (JS/blogs-data.js, used when the database is not set up).
   ===================================================================== */
const AppError = require("../utils/app-error.js");
const blogs = require("../services/blog.service.js");

// A slug is small letters, numbers and "-" only, e.g. letting-daylight-do-more
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

async function list(req, res) {
    const result = await blogs.listPosts();
    res.json({ ok: true, source: result.source, total: result.posts.length, posts: result.posts });
}

async function detail(req, res) {
    const slug = String(req.params.slug || "");
    if (slug.length > 120 || !SLUG_PATTERN.test(slug)) {
        throw new AppError(404, "We could not find that blog.", "blog_not_found");
    }

    const result = await blogs.findPost(slug);
    if (!result.post) {
        throw new AppError(404, "We could not find that blog.", "blog_not_found");
    }
    res.json({ ok: true, source: result.source, post: result.post, related: result.related });
}

module.exports = {
    list: list,
    detail: detail
};
