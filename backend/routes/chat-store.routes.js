/* =====================================================================
   CHAT STORE ROUTES (backend/routes/chat-store.routes.js)
   Saving chatbot conversations. Chat data has its own addresses and its
   own tables: it never uses /api/enquiry or the "enquiries" table.
   ===================================================================== */
const express = require("express");
const rateLimit = require("../middleware/rate-limit.js");
const { validateLead, validateMessages, validateContactRequest } = require("../middleware/validate-chat-store.js");
const controller = require("../controllers/chat-store.controller.js");

const router = express.Router();

// Chatbot (the website). Order: limit the visitor -> check the data -> save
router.post("/api/chat/lead", rateLimit(10), validateLead, controller.saveLead);
router.post("/api/chat/messages", rateLimit(90), validateMessages, controller.saveMessages);
router.post("/api/chat/contact", rateLimit(5), validateContactRequest, controller.saveContact);

// Reading conversations back (admin panel) is in routes/admin.routes.js (part 7).

module.exports = router;
