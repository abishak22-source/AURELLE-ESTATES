/* =====================================================================
   ADMIN ROUTES (backend/routes/admin.routes.js)

   Every address of the admin panel API, and who may use it:
      requireAdmin()           any active admin user (admin or editor)
      requireAdmin(["admin"])  admins only (customer data, users, settings)
   Requests that change data also need the X-Requested-With header
   (see middleware/admin-session.js). The panel itself is ADMIN/index.html,
   served at http://localhost:5000/admin/.
   ===================================================================== */
const express = require("express");
const config = require("../config");
const rateLimit = require("../middleware/rate-limit.js");
const { requireAdmin } = require("../middleware/admin-session.js");
const controller = require("../controllers/admin.controller.js");
const records = require("../controllers/records.controller.js");

const router = express.Router();
const anyAdmin = requireAdmin();
const adminsOnly = requireAdmin(["admin"]);

// Images arrive as raw bytes (the browser sends the file itself, max 8 MB)
const imageBody = express.raw({ type: ["image/*", "application/octet-stream"], limit: config.storage.maxUploadBytes });
// PDF documents (brochures, floor plan files) arrive the same way, max 20 MB
const documentBody = express.raw({ type: ["application/pdf"], limit: config.storage.maxDocumentBytes });

// A generous limit for the whole admin API (300 requests per minute per person)
router.use("/api/admin", rateLimit(300));

// 1. Login
router.post("/api/admin/auth/login", controller.login);
router.post("/api/admin/auth/logout", controller.logout);
router.get("/api/admin/auth/me", anyAdmin, controller.me);
router.post("/api/admin/auth/password", anyAdmin, controller.changePassword);
router.put("/api/admin/auth/profile", anyAdmin, controller.updateProfile);      // my own display name

// 2. Dashboard + importing the website files
router.get("/api/admin/dashboard", anyAdmin, controller.getDashboard);
router.post("/api/admin/import", adminsOnly, controller.importContent);

// 3. Properties
router.get("/api/admin/properties", anyAdmin, controller.listProperties);
router.post("/api/admin/properties/preview", anyAdmin, controller.previewProperty);
router.get("/api/admin/properties/reference-photos/:slug", anyAdmin, controller.propertyReferencePhotos);

// 3b. Property-wise records (see controllers/records.controller.js):
//     documents and units for every admin; bookings and payments (customer
//     details) for admins only
router.get("/api/admin/properties/:id/records", anyAdmin, records.propertyRecordsAll);
router.post("/api/admin/properties/:id/documents", anyAdmin, records.createPropertyDocument);
router.post("/api/admin/properties/:id/documents/checklist", anyAdmin, records.propertyChecklist);
router.put("/api/admin/properties/:id/documents/:docId", anyAdmin, records.updatePropertyDocument);
router.delete("/api/admin/properties/:id/documents/:docId", anyAdmin, records.deletePropertyDocument);
router.post("/api/admin/properties/:id/units", anyAdmin, records.createUnit);
router.put("/api/admin/properties/:id/units/:unitId", anyAdmin, records.updateUnit);
router.delete("/api/admin/properties/:id/units/:unitId", anyAdmin, records.deleteUnit);
router.post("/api/admin/properties/:id/bookings", adminsOnly, records.createBooking);
router.put("/api/admin/properties/:id/bookings/:bookingId", adminsOnly, records.updateBooking);
router.delete("/api/admin/properties/:id/bookings/:bookingId", adminsOnly, records.deleteBooking);
router.post("/api/admin/properties/:id/bookings/:bookingId/payments", adminsOnly, records.createPayment);
router.delete("/api/admin/properties/:id/payments/:paymentId", adminsOnly, records.deletePayment);
router.get("/api/admin/properties/:id", anyAdmin, controller.getProperty);
router.post("/api/admin/properties", anyAdmin, controller.createProperty);
router.put("/api/admin/properties/:id", anyAdmin, controller.updateProperty);
router.delete("/api/admin/properties/:id", anyAdmin, controller.deleteProperty);

// 4. Blogs
router.get("/api/admin/blogs", anyAdmin, controller.listBlogs);
router.post("/api/admin/blogs/preview", anyAdmin, controller.previewBlog);
router.get("/api/admin/blogs/:id", anyAdmin, controller.getBlog);
router.post("/api/admin/blogs", anyAdmin, controller.createBlog);
router.put("/api/admin/blogs/:id", anyAdmin, controller.updateBlog);
router.patch("/api/admin/blogs/:id/publish", anyAdmin, controller.publishBlog);
router.delete("/api/admin/blogs/:id", anyAdmin, controller.deleteBlog);

// 4b. Blog-wise records: images, supporting documents, related properties
router.get("/api/admin/blogs/:id/records", anyAdmin, records.blogRecordsAll);
router.post("/api/admin/blogs/:id/media", anyAdmin, records.createBlogMedia);
router.put("/api/admin/blogs/:id/media/:mediaId", anyAdmin, records.updateBlogMedia);
router.delete("/api/admin/blogs/:id/media/:mediaId", anyAdmin, records.deleteBlogMedia);
router.post("/api/admin/blogs/:id/documents", anyAdmin, records.createBlogDocument);
router.put("/api/admin/blogs/:id/documents/:docId", anyAdmin, records.updateBlogDocument);
router.delete("/api/admin/blogs/:id/documents/:docId", anyAdmin, records.deleteBlogDocument);
router.put("/api/admin/blogs/:id/related-properties", anyAdmin, records.setBlogRelated);

// 5. Small tables: property categories, blog categories, FAQs, testimonials
["property-categories", "blog-categories", "faqs", "testimonials"].forEach(function (kind) {
    const handlers = controller.tableHandlers(kind);
    router.get("/api/admin/" + kind, anyAdmin, handlers.list);
    router.post("/api/admin/" + kind, anyAdmin, handlers.create);
    router.put("/api/admin/" + kind + "/:id", anyAdmin, handlers.update);
    router.delete("/api/admin/" + kind + "/:id", anyAdmin, handlers.remove);
});

// 6. Enquiries = WEBSITE FORMS ONLY (Contact page, home page). Table "enquiries".
//    Customer data: admins only.
router.get("/api/admin/enquiries", adminsOnly, controller.listEnquiries);
router.get("/api/admin/enquiries/stats", adminsOnly, controller.enquiryStats);
router.get("/api/admin/enquiries/export", adminsOnly, controller.exportEnquiries);
router.get("/api/admin/enquiries/:id", adminsOnly, controller.getEnquiry);
router.patch("/api/admin/enquiries/:id", adminsOnly, controller.updateEnquiry);
router.delete("/api/admin/enquiries/:id", adminsOnly, controller.deleteEnquiry);

// 7. Chat conversations = CHATBOT ONLY. Tables customers, conversations,
//    chat_messages, chat_contact_requests. Admins only. Status and notes can
//    be changed; the messages themselves are never changed or deleted.
router.get("/api/admin/conversations", adminsOnly, controller.listConversations);
router.get("/api/admin/conversations/stats", adminsOnly, controller.conversationStats);
router.get("/api/admin/conversations/export", adminsOnly, controller.exportConversations);
router.get("/api/admin/conversations/:id", adminsOnly, controller.getConversation);
router.patch("/api/admin/conversations/:id", adminsOnly, controller.updateConversation);
router.get("/api/admin/conversations/:id/export", adminsOnly, controller.exportConversation);
router.get("/api/admin/chat-requests", adminsOnly, controller.listChatRequests);
router.get("/api/admin/customers", adminsOnly, controller.listCustomers);
router.get("/api/admin/customers/:id", adminsOnly, controller.getCustomer);

// 7b. Questions the chatbot could not answer (editors too: they write the FAQs)
router.get("/api/admin/unanswered", anyAdmin, controller.listUnanswered);
router.patch("/api/admin/unanswered/:id", anyAdmin, controller.updateUnanswered);
router.delete("/api/admin/unanswered/:id", anyAdmin, controller.deleteUnanswered);

// 8. Website settings (editors: content + offers only, checked in the controller)
router.get("/api/admin/settings", anyAdmin, controller.getSettings);
router.put("/api/admin/settings/:key", anyAdmin, controller.saveSettings);
router.post("/api/admin/settings/:key/reset", anyAdmin, controller.resetSettings);

// 9. Media library
router.get("/api/admin/media", anyAdmin, controller.listMedia);
router.get("/api/admin/media/site-images", anyAdmin, controller.siteImages);
router.post("/api/admin/media", anyAdmin, imageBody, controller.uploadMedia);
router.post("/api/admin/media/document", anyAdmin, documentBody, controller.uploadDocument);
router.get("/api/admin/media/:id/usage", anyAdmin, controller.mediaUsage);
router.put("/api/admin/media/:id", anyAdmin, controller.updateMedia);
router.post("/api/admin/media/:id/replace", anyAdmin, imageBody, controller.replaceMedia);
router.delete("/api/admin/media/:id", anyAdmin, controller.deleteMedia);

// 10. Admin users
router.get("/api/admin/users", adminsOnly, controller.listUsers);
router.post("/api/admin/users", adminsOnly, controller.createUser);
router.put("/api/admin/users/:id", adminsOnly, controller.updateUser);
router.post("/api/admin/users/:id/password", adminsOnly, controller.setUserPassword);

// 11. Activity log
router.get("/api/admin/activity", adminsOnly, controller.listActivity);
router.get("/api/admin/activity/export", adminsOnly, controller.exportActivity);

// 12. Preview unpublished items on the real website pages (?preview=1)
router.get("/api/admin/preview/property/:slug", anyAdmin, controller.previewPropertyBySlug);
router.get("/api/admin/preview/blog/:slug", anyAdmin, controller.previewBlogBySlug);

module.exports = router;
