/* =====================================================================
   PROPERTY CONTROLLER (backend/controllers/property.controller.js)

   GET /api/properties?area=adyar&type=villa&bedrooms=4   (Find a home page)
   GET /api/properties/:slug                              (property detail page)
   Empty filters mean "any". The matching rule lives in JS/properties-data.js.
   ===================================================================== */
const AppError = require("../utils/app-error.js");
const properties = require("../services/property.service.js");

function list(req, res) {
    const filters = {
        area: String(req.query.area || ""),
        type: String(req.query.type || ""),
        bedrooms: String(req.query.bedrooms || "")
    };

    // Bedrooms must be a whole number from 1 to 5 (5 means "5 or more")
    const validBedrooms = ["", "1", "2", "3", "4", "5"];
    if (validBedrooms.indexOf(filters.bedrooms) === -1) {
        throw new AppError(400, "Choose a bedroom count from 1 to 5.", "bad_bedrooms");
    }

    const results = properties.filterForWebsite(filters);
    res.json({ ok: true, total: results.length, properties: results });
}

function detail(req, res) {
    const property = properties.findBySlug(req.params.slug);
    if (!property) {
        throw new AppError(404, "We could not find that home.", "home_not_found");
    }
    res.json({ ok: true, property: property });
}

module.exports = {
    list: list,
    detail: detail
};
