/* =====================================================================
   CHAT ROUTES (backend/routes/chat.routes.js)
   ===================================================================== */
const express = require("express");
const config = require("../config");
const rateLimit = require("../middleware/rate-limit.js");
const validateChat = require("../middleware/validate-chat.js");
const controller = require("../controllers/chat.controller.js");

const router = express.Router();

// Order: limit the visitor -> check the request -> answer it
router.post("/api/chat", rateLimit(config.chat.rateLimitPerMinute), validateChat, controller.reply);

module.exports = router;
