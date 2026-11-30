/* =====================================================================
   SYSTEM ROUTES (backend/routes/system.routes.js)
   ===================================================================== */
const express = require("express");
const localOnly = require("../middleware/local-only.js");
const controller = require("../controllers/system.controller.js");

const router = express.Router();

router.get("/", controller.home);                          // "server is running"
router.get("/api/health", controller.health);              // which parts are set up
router.get("/test-email", localOnly, controller.testEmail); // Gmail test (this computer only)

module.exports = router;
