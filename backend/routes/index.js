/* =====================================================================
   ALL ROUTES (backend/routes/index.js)
   Adds every route file to the app. To add a new group of routes,
   create routes/<name>.routes.js and add one line below.
   ===================================================================== */
const express = require("express");

const router = express.Router();

router.use(require("./system.routes.js"));
router.use(require("./public.routes.js"));       // site-data.js: admin panel content for every page
router.use(require("./admin.routes.js"));        // the admin panel API (/api/admin/...)
router.use(require("./property.routes.js"));
router.use(require("./blog.routes.js"));         // blogs (Blogs page + blog detail page)
router.use(require("./enquiry.routes.js"));
router.use(require("./chat.routes.js"));
router.use(require("./chat-session.routes.js"));
router.use(require("./chat-store.routes.js"));     // customers, conversations, chat_messages

module.exports = router;
