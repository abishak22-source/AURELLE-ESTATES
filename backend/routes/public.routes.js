/* =====================================================================
   PUBLIC SITE DATA (backend/routes/public.routes.js)

   GET /api/public/site-data.js?parts=properties,blogs
   A small JavaScript file that every website page loads BEFORE its own
   scripts. It lays the content managed in the admin panel over the
   website files:
      window.SITE_CONFIG   contact details, menu, footer, offers, reviews...
      window.SITE_CONTENT  page text and images (JS/core.js part 0 shows them)
      window.propertyListings / window.blogPosts   (when they come from the database)
   If the backend is switched off, this file simply fails to load and the
   website shows the content of its own files, exactly as before.
   ===================================================================== */
const express = require("express");
const contentStore = require("../services/content-store.service.js");

const router = express.Router();
const ALLOWED_PARTS = ["properties", "blogs"];

router.get("/api/public/site-data.js", function (req, res) {
    const parts = String(req.query.parts || "").split(",").filter(function (part) {
        return ALLOWED_PARTS.indexOf(part) !== -1;
    });
    const data = contentStore.siteData(parts);

    // JSON inside a script: "<" is written as \u003c so the text can never close the <script> tag
    const LINE_SEPARATORS = new RegExp("[" + String.fromCharCode(0x2028) + String.fromCharCode(0x2029) + "]", "g");
    const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(LINE_SEPARATORS, " ");

    const script = [
        "/* ABI Estates - content from the admin panel (" + (data.loadedAt || "not loaded") + ") */",
        "(function () {",
        "    var data = " + json + ";",
        "    var root = (document.body && document.body.getAttribute(\"data-root\")) || \"\";",
        "    // Image: a file name from IMAGES/ or a full https:// address from the media library",
        "    function imagePath(name) {",
        "        if (!name) { return \"\"; }",
        "        if (/^https:\\/\\//.test(name)) { return name; }",
        "        return root + \"IMAGES/\" + name;",
        "    }",
        "    window.SITE_CONFIG = window.SITE_CONFIG || {};",
        "    Object.keys(data.config).forEach(function (key) { window.SITE_CONFIG[key] = data.config[key]; });",
        "    window.SITE_CONTENT = data.content || {};",
        "    window.SITE_CATEGORIES = data.categories || [];",
        "    window.SITE_DATA_SOURCES = data.sources;",
        "    if (data.properties) {",
        "        data.properties.forEach(function (home) { home.image = imagePath(home.image); });",
        "        window.propertyListings = data.properties;",
        "    }",
        "    if (data.blogs) {",
        "        window.blogPosts = data.blogs;",
        "    }",
        "})();"
    ].join("\n");

    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");   // always ask for the latest content
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(script);
});

module.exports = router;
