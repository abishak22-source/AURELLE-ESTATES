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

const router = express.Router();
const anyAdmin = requireAdmin();
const adminsOnly = requireAdmin(["admin"]);

// Images arrive as raw bytes (the browser sends the file itself, max 8 MB)
const imageBody = express.raw({ type: ["image/*", "application/octet-stream"], limit: config.storage.maxUploadBytes });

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

// 5. Small tables: property categories, blog categories, FAQs, testimonials
["property-categories", "blog-categories", "faqs", "testimonials"].forEach(function (kind) {
    const handlers = controller.tableHandlers(kind);
    router.get("/api/admin/" + kind, anyAdmin, handlers.list);
    router.post("/api/admin/" + kind, anyAdmin, handlers.create);
    router.put("/api/admin/" + kind + "/:id", anyAdmin, handlers.update);
    router.delete("/api/admin/" + kind + "/:id", anyAdmin, handlers.remove);
});

// 6. Enquiries (customer data: admins only)
router.get("/api/admin/enquiries", adminsOnly, controller.listEnquiries);
router.get("/api/admin/enquiries/export", adminsOnly, controller.exportEnquiries);
router.get("/api/admin/enquiries/:id", adminsOnly, controller.getEnquiry);
router.patch("/api/admin/enquiries/:id", adminsOnly, controller.updateEnquiry);
router.delete("/api/admin/enquiries/:id", adminsOnly, controller.deleteEnquiry);

// 7. Chatbot conversations and customers (read-only, admins only)
router.get("/api/admin/conversations", adminsOnly, controller.listConversations);
router.get("/api/admin/conversations/export", adminsOnly, controller.exportConversations);
router.get("/api/admin/conversations/:id", adminsOnly, controller.getConversation);
router.get("/api/admin/conversations/:id/export", adminsOnly, controller.exportConversation);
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
