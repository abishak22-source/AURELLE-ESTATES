/* Chat session storage endpoint. */
const express = require("express");
const rateLimit = require("../middleware/rate-limit.js");
const validateChatSession = require("../middleware/validate-chat-session.js");
const controller = require("../controllers/chat-session.controller.js");

const router = express.Router();
router.post("/api/chat-session", rateLimit(30), validateChatSession, controller.save);

module.exports = router;
