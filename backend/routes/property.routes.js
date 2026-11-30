/* =====================================================================
   PROPERTY ROUTES (backend/routes/property.routes.js)
   ===================================================================== */
const express = require("express");
const controller = require("../controllers/property.controller.js");

const router = express.Router();

router.get("/api/properties", controller.list);          // search (Find a home page)
router.get("/api/properties/:slug", controller.detail);  // one home (property page)

module.exports = router;
