/* =====================================================================
   RECORDS CONTROLLER (backend/controllers/records.controller.js)

   Property-wise and blog-wise records for the admin panel.
   Each handler reads the request, calls the service and sends JSON.

   Property (:id = property id)
     GET    /api/admin/properties/:id/records                 documents, units, counts (+ bookings for admins)
     POST   /api/admin/properties/:id/documents               add a document
     POST   /api/admin/properties/:id/documents/checklist     add the standard "missing" documents
     PUT    /api/admin/properties/:id/documents/:docId        edit a document (status, file...)
     DELETE /api/admin/properties/:id/documents/:docId
     POST   /api/admin/properties/:id/units                   add a unit
     PUT    /api/admin/properties/:id/units/:unitId
     DELETE /api/admin/properties/:id/units/:unitId
     POST   /api/admin/properties/:id/bookings                admins only (customer details)
     PUT    /api/admin/properties/:id/bookings/:bookingId     admins only
     DELETE /api/admin/properties/:id/bookings/:bookingId     admins only
     POST   /api/admin/properties/:id/bookings/:bookingId/payments   admins only
     DELETE /api/admin/properties/:id/payments/:paymentId           admins only

   Blog (:id = blog id)
     GET    /api/admin/blogs/:id/records                      images, documents, related properties
     POST   /api/admin/blogs/:id/media | PUT/DELETE .../media/:mediaId
     POST   /api/admin/blogs/:id/documents | PUT/DELETE .../documents/:docId
     PUT    /api/admin/blogs/:id/related-properties           { propertyIds: [...] }
   ===================================================================== */
const propertyRecords = require("../services/admin/property-records.admin.js");
const blogRecords = require("../services/admin/blog-records.admin.js");

// ---------- PROPERTY ----------
async function propertyRecordsAll(req, res) {
    res.json(Object.assign({ ok: true }, await propertyRecords.records(req.admin, req.params.id)));
}
async function createPropertyDocument(req, res) {
    const item = await propertyRecords.documents.create(req.admin, req.params.id, req.body || {});
    res.status(201).json({ ok: true, item: item, message: "Document added." });
}
async function propertyChecklist(req, res) {
    const added = await propertyRecords.documents.checklist(req.admin, req.params.id);
    let message = "Every standard document is already listed.";
    if (added > 0) {
        message = added + " missing documents added to the checklist.";
    }
    res.json({ ok: true, added: added, message: message });
}
async function updatePropertyDocument(req, res) {
    const item = await propertyRecords.documents.update(req.admin, req.params.id, req.params.docId, req.body || {});
    res.json({ ok: true, item: item, message: "Document saved." });
}
async function deletePropertyDocument(req, res) {
    await propertyRecords.documents.remove(req.admin, req.params.id, req.params.docId);
    res.json({ ok: true, message: "Document deleted." });
}
async function createUnit(req, res) {
    const item = await propertyRecords.createUnit(req.admin, req.params.id, req.body || {});
    res.status(201).json({ ok: true, item: item, message: "Unit added." });
}
async function updateUnit(req, res) {
    const item = await propertyRecords.updateUnit(req.admin, req.params.id, req.params.unitId, req.body || {});
    res.json({ ok: true, item: item, message: "Unit saved." });
}
async function deleteUnit(req, res) {
    await propertyRecords.removeUnit(req.admin, req.params.id, req.params.unitId);
    res.json({ ok: true, message: "Unit deleted." });
}
async function createBooking(req, res) {
    const item = await propertyRecords.createBooking(req.admin, req.params.id, req.body || {});
    res.status(201).json({ ok: true, item: item, message: "Booking added." });
}
async function updateBooking(req, res) {
    const item = await propertyRecords.updateBooking(req.admin, req.params.id, req.params.bookingId, req.body || {});
    res.json({ ok: true, item: item, message: "Booking saved." });
}
async function deleteBooking(req, res) {
    await propertyRecords.removeBooking(req.admin, req.params.id, req.params.bookingId);
    res.json({ ok: true, message: "Booking deleted." });
}
async function createPayment(req, res) {
    const item = await propertyRecords.createPayment(req.admin, req.params.id, req.params.bookingId, req.body || {});
    res.status(201).json({ ok: true, item: item, message: "Payment recorded." });
}
async function deletePayment(req, res) {
    await propertyRecords.removePayment(req.admin, req.params.id, req.params.paymentId);
    res.json({ ok: true, message: "Payment deleted." });
}

// ---------- BLOG ----------
async function blogRecordsAll(req, res) {
    res.json(Object.assign({ ok: true }, await blogRecords.records(req.params.id)));
}
async function createBlogMedia(req, res) {
    const item = await blogRecords.createMedia(req.admin, req.params.id, req.body || {});
    res.status(201).json({ ok: true, item: item, message: "Image added." });
}
async function updateBlogMedia(req, res) {
    const item = await blogRecords.updateMedia(req.admin, req.params.id, req.params.mediaId, req.body || {});
    res.json({ ok: true, item: item, message: "Image saved." });
}
async function deleteBlogMedia(req, res) {
    await blogRecords.removeMedia(req.admin, req.params.id, req.params.mediaId);
    res.json({ ok: true, message: "Image removed." });
}
async function createBlogDocument(req, res) {
    const item = await blogRecords.documents.create(req.admin, req.params.id, req.body || {});
    res.status(201).json({ ok: true, item: item, message: "Document added." });
}
async function updateBlogDocument(req, res) {
    const item = await blogRecords.documents.update(req.admin, req.params.id, req.params.docId, req.body || {});
    res.json({ ok: true, item: item, message: "Document saved." });
}
async function deleteBlogDocument(req, res) {
    await blogRecords.documents.remove(req.admin, req.params.id, req.params.docId);
    res.json({ ok: true, message: "Document deleted." });
}
async function setBlogRelated(req, res) {
    const count = await blogRecords.setRelated(req.admin, req.params.id, (req.body || {}).propertyIds);
    res.json({ ok: true, count: count, message: "Related properties saved." });
}

module.exports = {
    propertyRecordsAll: propertyRecordsAll,
    createPropertyDocument: createPropertyDocument,
    propertyChecklist: propertyChecklist,
    updatePropertyDocument: updatePropertyDocument,
    deletePropertyDocument: deletePropertyDocument,
    createUnit: createUnit,
    updateUnit: updateUnit,
    deleteUnit: deleteUnit,
    createBooking: createBooking,
    updateBooking: updateBooking,
    deleteBooking: deleteBooking,
    createPayment: createPayment,
    deletePayment: deletePayment,
    blogRecordsAll: blogRecordsAll,
    createBlogMedia: createBlogMedia,
    updateBlogMedia: updateBlogMedia,
    deleteBlogMedia: deleteBlogMedia,
    createBlogDocument: createBlogDocument,
    updateBlogDocument: updateBlogDocument,
    deleteBlogDocument: deleteBlogDocument,
    setBlogRelated: setBlogRelated
};
