/* =====================================================================
   BLOG ROUTES (backend/routes/blog.routes.js)
   ===================================================================== */
const express = require("express");
const controller = require("../controllers/blog.controller.js");

const router = express.Router();

router.get("/api/blogs", controller.list);          // Blogs page (all cards)
router.get("/api/blogs/:slug", controller.detail);  // one blog (blog detail page)

module.exports = router;
