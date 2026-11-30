/* =====================================================================
   CHAT STORE ROUTES (backend/routes/chat-store.routes.js)
   Saving chatbot conversations, and reading them back for an admin dashboard.
   ===================================================================== */
const express = require("express");
const rateLimit = require("../middleware/rate-limit.js");
const adminAuth = require("../middleware/admin-auth.js");
const { validateLead, validateMessages } = require("../middleware/validate-chat-store.js");
const controller = require("../controllers/chat-store.controller.js");

const router = express.Router();

// Chatbot (the website). Order: limit the visitor -> check the data -> save
router.post("/api/chat/lead", rateLimit(10), validateLead, controller.saveLead);
router.post("/api/chat/messages", rateLimit(90), validateMessages, controller.saveMessages);

// Admin dashboard (needs the x-admin-key header)
router.get("/api/admin/conversations", adminAuth, controller.listConversations);
router.get("/api/admin/conversations/:id", adminAuth, controller.getConversation);
router.get("/api/admin/customers", adminAuth, controller.listCustomers);
router.get("/api/admin/customers/:id", adminAuth, controller.getCustomer);

module.exports = router;
