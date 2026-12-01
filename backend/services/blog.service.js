/* =====================================================================
   BLOG SERVICE (backend/services/blog.service.js)

   The published blogs for the website. They are kept by
   content-store.service.js: the Supabase "blogs" table (managed in the
   admin panel), or JS/blogs-data.js until that table has blogs.
   Used by the /api/blogs routes (Blogs page and blog detail page).
   ===================================================================== */
const contentStore = require("./content-store.service.js");


/* ---------- SHORT VERSION FOR BLOG CARDS ----------
   Cards do not need the full article text. */
function summary(post) {
    return {
        slug: post.slug,
        title: post.title,
        category: post.category,
        readMinutes: post.readMinutes,
        publishedOn: post.publishedOn,
        author: post.author,
        image: post.image,
        imageAlt: post.imageAlt,
        excerpt: post.excerpt,
        tags: post.tags || []
    };
}


/* ---------- RELATED BLOGS ----------
   Up to 3 other blogs: the same category first, then the rest in page order. */
function relatedPosts(post, allPosts) {
    const related = [];
    allPosts.forEach(function (other) {
        if (related.length < 3 && other.slug !== post.slug && other.category === post.category) {
            related.push(other);
        }
    });
    allPosts.forEach(function (other) {
        if (related.length < 3 && other.slug !== post.slug && related.indexOf(other) === -1) {
            related.push(other);
        }
    });
    return related.map(summary);
}


/* ---------- USED BY THE CONTROLLER ---------- */

// Every published blog (short version), in page order
async function listPosts() {
    return {
        source: contentStore.getSources().blogs,
        posts: contentStore.getBlogs().map(summary)
    };
}

// One full blog and its related blogs. post is null if the slug is unknown.
async function findPost(slug) {
    const allPosts = contentStore.getBlogs();
    let post = null;
    allPosts.forEach(function (item) {
        if (item.slug === slug) {
            post = item;
        }
    });
    if (!post) {
        return { source: contentStore.getSources().blogs, post: null, related: [] };
    }
    return {
        source: contentStore.getSources().blogs,
        post: post,
        related: relatedPosts(post, allPosts)
    };
}

module.exports = {
    listPosts: listPosts,
    findPost: findPost,
    summary: summary,
    relatedPosts: relatedPosts
};
