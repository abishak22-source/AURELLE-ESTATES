/* =====================================================================
   ENQUIRY ROUTES (backend/routes/enquiry.routes.js)
   ===================================================================== */
const express = require("express");
const rateLimit = require("../middleware/rate-limit.js");
const validateEnquiry = require("../middleware/validate-enquiry.js");
const controller = require("../controllers/enquiry.controller.js");

const router = express.Router();

// Order: at most 5 enquiries per visitor per minute -> check the fields -> save
router.post("/api/enquiry", rateLimit(5), validateEnquiry, controller.create);

module.exports = router;
