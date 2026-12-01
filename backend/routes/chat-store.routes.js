/* =====================================================================
   CHAT STORE ROUTES (backend/routes/chat-store.routes.js)
   Saving chatbot conversations, and reading them back for an admin dashboard.
   ===================================================================== */
const express = require("express");
const rateLimit = require("../middleware/rate-limit.js");
const { validateLead, validateMessages } = require("../middleware/validate-chat-store.js");
const controller = require("../controllers/chat-store.controller.js");

const router = express.Router();

// Chatbot (the website). Order: limit the visitor -> check the data -> save
router.post("/api/chat/lead", rateLimit(10), validateLead, controller.saveLead);
router.post("/api/chat/messages", rateLimit(90), validateMessages, controller.saveMessages);

// Reading conversations back (admin panel) moved to routes/admin.routes.js:
// the same addresses now accept the admin panel login OR the x-admin-key header.

module.exports = router;
