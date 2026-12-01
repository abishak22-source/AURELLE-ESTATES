/* =====================================================================
   ADMIN CONTROLLER (backend/controllers/admin.controller.js)

   Reads each admin panel request, calls the right service and sends the
   answer as JSON. The routes (and who may use them) are listed in
   backend/routes/admin.routes.js. The real work is in services/admin/.
   ===================================================================== */
const config = require("../config");
const AppError = require("../utils/app-error.js");
const { sendCsv } = require("../utils/csv.js");
const auth = require("../services/admin-auth.service.js");
const activity = require("../services/activity.service.js");
const session = require("../middleware/admin-session.js");
const contentStore = require("../services/content-store.service.js");
const chatStore = require("../services/chat-store.service.js");
const properties = require("../services/admin/properties.admin.js");
const blogs = require("../services/admin/blogs.admin.js");
const enquiries = require("../services/admin/enquiries.admin.js");
const tables = require("../services/admin/simple-tables.admin.js");
const settings = require("../services/admin/settings.admin.js");
const media = require("../services/admin/media.admin.js");
const dashboard = require("../services/admin/dashboard.admin.js");
const importer = require("../services/admin/import.admin.js");
const unanswered = require("../services/admin/unanswered.admin.js");
const validate = require("../utils/validate.js");


/* ---------- 1. LOGIN / LOGOUT / PASSWORD ---------- */
const failedLogins = {};   // visitor IP -> times of recent failed logins

function tooManyLogins(ip) {
    const now = Date.now();
    failedLogins[ip] = (failedLogins[ip] || []).filter(function (time) {
        return now - time < 15 * 60 * 1000;
    });
    return failedLogins[ip].length >= config.admin.loginAttemptsPer15Min;
}

async function login(req, res) {
    session.checkCsrf(req);
    if (tooManyLogins(req.ip)) {
        throw new AppError(429, "Too many login attempts. Please wait 15 minutes and try again.", "login_rate_limited");
    }
    const email = String((req.body && req.body.email) || "").trim().toLowerCase().slice(0, 200);
    const password = String((req.body && req.body.password) || "").slice(0, 200);
    if (!email || !password) {
        throw new AppError(400, "Please enter your email and password.", "invalid_input");
    }
    try {
        const result = await auth.login(email, password);
        session.setSessionCookies(res, result.session);
        failedLogins[req.ip] = [];
        await activity.log(result.admin, "login", "admin", result.admin.user_id, "Logged in");
        res.json({ ok: true, admin: auth.publicAdmin(result.admin) });
    } catch (error) {
        if (error.status === 401 || error.status === 403) {
            failedLogins[req.ip].push(Date.now());
        }
        throw error;
    }
}

async function logout(req, res) {
    session.checkCsrf(req);
    const cookies = session.readCookies(req);
    await auth.signOut(cookies[session.ACCESS_COOKIE]);
    session.clearSessionCookies(res);
    res.json({ ok: true });
}

function me(req, res) {
    res.json({ ok: true, admin: auth.publicAdmin(req.admin) });
}

async function changePassword(req, res) {
    if (!req.admin.user_id) {
        throw new AppError(400, "The API key has no password to change.", "invalid_input");
    }
    await auth.changePassword(req.admin, req.body.currentPassword, req.body.newPassword);
    await activity.log(req.admin, "password", "admin", req.admin.user_id, "Changed own password");
    res.json({ ok: true, message: "Your password has been changed." });
}


// My profile: change my own display name
async function updateProfile(req, res) {
    const admin = await auth.updateOwnProfile(req.admin, req.body && req.body.fullName);
    await activity.log(req.admin, "update", "admin", admin.id, "Changed own display name to \"" + admin.fullName + "\"");
    res.json({ ok: true, admin: admin, message: "Your profile has been saved." });
}


/* ---------- 2. DASHBOARD + IMPORT ---------- */
async function getDashboard(req, res) {
    res.json({ ok: true, dashboard: await dashboard.summary(req.admin) });
}

async function importContent(req, res) {
    let parts = Array.isArray(req.body.parts) ? req.body.parts : importer.PARTS;
    parts = parts.filter(function (part) { return importer.PARTS.indexOf(part) !== -1; });
    res.json({ ok: true, report: await importer.importContent(req.admin, parts) });
}


/* ---------- 3. PROPERTIES ---------- */
async function listProperties(req, res) {
    res.json(Object.assign({ ok: true }, await properties.list(req.query)));
}
async function getProperty(req, res) {
    res.json({ ok: true, item: await properties.get(req.params.id) });
}
async function createProperty(req, res) {
    res.status(201).json({ ok: true, item: await properties.create(req.admin, req.body || {}), message: "Property added." });
}
async function updateProperty(req, res) {
    res.json({ ok: true, item: await properties.update(req.admin, req.params.id, req.body || {}), message: "Property saved." });
}
async function deleteProperty(req, res) {
    await properties.remove(req.admin, req.params.id);
    res.json({ ok: true, message: "Property deleted." });
}
async function previewProperty(req, res) {
    res.json({ ok: true, property: await properties.preview(req.body || {}) });
}


/* ---------- 4. BLOGS ---------- */
async function listBlogs(req, res) {
    res.json(Object.assign({ ok: true }, await blogs.list(req.query)));
}
async function getBlog(req, res) {
    res.json({ ok: true, item: await blogs.get(req.params.id) });
}
async function createBlog(req, res) {
    res.status(201).json({ ok: true, item: await blogs.create(req.admin, req.body || {}), message: "Blog created." });
}
async function updateBlog(req, res) {
    res.json({ ok: true, item: await blogs.update(req.admin, req.params.id, req.body || {}), message: "Blog saved." });
}
async function publishBlog(req, res) {
    const published = req.body && req.body.published === true;
    await blogs.setPublished(req.admin, req.params.id, published);
    res.json({ ok: true, message: published ? "Blog published." : "Blog unpublished (now a draft)." });
}
async function deleteBlog(req, res) {
    await blogs.remove(req.admin, req.params.id);
    res.json({ ok: true, message: "Blog deleted." });
}
async function previewBlog(req, res) {
    res.json({ ok: true, post: await blogs.preview(req.body || {}) });
}


/* ---------- 5. SMALL TABLES (categories, FAQs, testimonials) ---------- */
function tableHandlers(kind) {
    return {
        list: async function (req, res) {
            res.json(Object.assign({ ok: true }, await tables.list(kind, req.query)));
        },
        create: async function (req, res) {
            res.status(201).json({ ok: true, item: await tables.create(kind, req.admin, req.body || {}), message: "Added." });
        },
        update: async function (req, res) {
            res.json({ ok: true, item: await tables.update(kind, req.admin, req.params.id, req.body || {}), message: "Saved." });
        },
        remove: async function (req, res) {
            await tables.remove(kind, req.admin, req.params.id);
            res.json({ ok: true, message: "Deleted." });
        }
    };
}


/* ---------- 6. ENQUIRIES ---------- */
async function listEnquiries(req, res) {
    res.json(Object.assign({ ok: true, statuses: enquiries.STATUSES }, await enquiries.list(req.query)));
}
async function getEnquiry(req, res) {
    res.json({ ok: true, item: await enquiries.get(req.params.id) });
}
async function updateEnquiry(req, res) {
    res.json({ ok: true, item: await enquiries.update(req.admin, req.params.id, req.body || {}), message: "Enquiry saved." });
}
async function deleteEnquiry(req, res) {
    await enquiries.remove(req.admin, req.params.id);
    res.json({ ok: true, message: "Enquiry deleted." });
}
async function exportEnquiries(req, res) {
    const rows = await enquiries.exportRows(req.query);
    await activity.log(req.admin, "export", "enquiry", "", "Exported " + rows.length + " enquiries (CSV)");
    sendCsv(res, "abi-enquiries-" + new Date().toISOString().slice(0, 10) + ".csv", rows, enquiries.EXPORT_COLUMNS);
}


/* ---------- 7. CHATBOT CONVERSATIONS (read-only: history is never deleted) ---------- */
async function listConversations(req, res) {
    const page = validate.paging(req.query, 20);
    const result = await chatStore.listConversations({
        offset: page.offset,
        limit: page.limit,
        search: req.query.search,
        from: req.query.from,
        to: req.query.to,
        customerId: req.query.customerId ? String(req.query.customerId).replace(/[^0-9a-f-]/gi, "") : ""
    });
    res.json({ ok: true, total: result.total, page: page.page, perPage: page.limit, items: result.conversations });
}
async function getConversation(req, res) {
    const id = String(req.params.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
        throw new AppError(404, "Conversation not found.", "not_found");
    }
    res.json(Object.assign({ ok: true }, await chatStore.getConversation(id)));
}
async function exportConversations(req, res) {
    const result = await chatStore.listConversations({ offset: 0, limit: 5000, search: req.query.search, from: req.query.from, to: req.query.to });
    await activity.log(req.admin, "export", "conversation", "", "Exported " + result.conversations.length + " conversations (CSV)");
    sendCsv(res, "abi-chat-conversations-" + new Date().toISOString().slice(0, 10) + ".csv", result.conversations, [
        { key: "started_at", label: "Started" },
        { key: "last_message_at", label: "Last message" },
        { key: "customer_name", label: "Visitor name" },
        { key: "customer_phone", label: "Phone" },
        { key: "budget", label: "Budget" },
        { key: "property_type", label: "Property type" },
        { key: "location", label: "Location" },
        { key: "message_count", label: "Messages" },
        { key: "page_url", label: "Page" }
    ]);
}
async function exportConversation(req, res) {
    const id = String(req.params.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
        throw new AppError(404, "Conversation not found.", "not_found");
    }
    const result = await chatStore.getConversation(id);
    await activity.log(req.admin, "export", "conversation", id, "Exported one conversation (CSV)");
    sendCsv(res, "abi-chat-" + id.slice(0, 8) + ".csv", result.messages, [
        { key: "seq", label: "#" },
        { key: "created_at", label: "Time" },
        { key: "role", label: "Who" },
        { key: "content", label: "Message" },
        { key: "source", label: "Answered by" }
    ]);
}
async function listCustomers(req, res) {
    const page = validate.paging(req.query, 20);
    const result = await chatStore.listCustomers({ offset: page.offset, limit: page.limit, search: validate.searchTerm(req.query.search) });
    res.json({ ok: true, total: result.total, page: page.page, perPage: page.limit, items: result.customers });
}
async function getCustomer(req, res) {
    const id = String(req.params.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
        throw new AppError(404, "Customer not found.", "not_found");
    }
    res.json(Object.assign({ ok: true }, await chatStore.getCustomer(id)));
}


/* ---------- 7b. UNANSWERED CHATBOT QUESTIONS ---------- */
async function listUnanswered(req, res) {
    res.json(Object.assign({ ok: true, statuses: unanswered.STATUSES, reasons: unanswered.REASONS }, await unanswered.list(req.query)));
}
async function updateUnanswered(req, res) {
    res.json({ ok: true, item: await unanswered.update(req.admin, req.params.id, req.body || {}), message: "Question updated." });
}
async function deleteUnanswered(req, res) {
    await unanswered.remove(req.admin, req.params.id);
    res.json({ ok: true, message: "Question deleted." });
}


/* ---------- 8. WEBSITE SETTINGS ---------- */
// Editors may change page content and offers; everything else is for admins
const EDITOR_GROUPS = ["content", "offers"];

async function getSettings(req, res) {
    res.json(Object.assign({ ok: true, editorGroups: EDITOR_GROUPS }, await settings.getAll()));
}
async function saveSettings(req, res) {
    if (req.admin.role !== "admin" && EDITOR_GROUPS.indexOf(req.params.key) === -1) {
        throw new AppError(403, "Only admins can change these settings.", "forbidden_role");
    }
    res.json({ ok: true, value: await settings.save(req.admin, req.params.key, req.body || {}), message: "Settings saved. The website now shows the change." });
}
async function resetSettings(req, res) {
    if (req.admin.role !== "admin" && EDITOR_GROUPS.indexOf(req.params.key) === -1) {
        throw new AppError(403, "Only admins can change these settings.", "forbidden_role");
    }
    res.json({ ok: true, value: await settings.reset(req.admin, req.params.key), message: "Back to the default values." });
}


/* ---------- 9. MEDIA LIBRARY ---------- */
async function listMedia(req, res) {
    res.json(Object.assign({ ok: true, folders: media.FOLDERS }, await media.list(req.query)));
}
function siteImages(req, res) {
    res.json({ ok: true, items: media.siteImages() });
}
async function uploadMedia(req, res) {
    const item = await media.upload(req.admin, req.body, { folder: req.query.folder, fileName: req.query.name, alt: req.query.alt });
    res.status(201).json({ ok: true, item: item, message: "Image uploaded." });
}
async function replaceMedia(req, res) {
    res.json({ ok: true, item: await media.replace(req.admin, req.params.id, req.body), message: "Image replaced." });
}
async function updateMedia(req, res) {
    res.json({ ok: true, item: await media.update(req.admin, req.params.id, req.body || {}), message: "Image details saved." });
}
async function mediaUsage(req, res) {
    const item = await media.get(req.params.id);
    res.json({ ok: true, usage: await media.usage(item.url) });
}
async function deleteMedia(req, res) {
    await media.remove(req.admin, req.params.id, req.query.force === "1");
    res.json({ ok: true, message: "Image deleted." });
}


/* ---------- 10. ADMIN USERS (admins only) ---------- */
async function listUsers(req, res) {
    res.json({ ok: true, items: await auth.listAdmins() });
}
async function createUser(req, res) {
    const body = req.body || {};
    const user = await auth.createAdmin({ email: body.email, password: body.password, fullName: body.fullName, role: body.role });
    await activity.log(req.admin, "create", "admin", user.id, "Gave admin panel access to " + user.email + " (" + user.role + ")");
    res.status(201).json({ ok: true, item: user, message: "Admin user added." });
}
async function updateUser(req, res) {
    const id = String(req.params.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
        throw new AppError(404, "Admin user not found.", "not_found");
    }
    const user = await auth.updateAdmin(req.admin, id, req.body || {});
    await activity.log(req.admin, "update", "admin", id, "Updated admin user " + user.email + " (" + user.role + (user.isActive ? "" : ", switched off") + ")");
    res.json({ ok: true, item: user, message: "Admin user saved." });
}
async function setUserPassword(req, res) {
    const id = String(req.params.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
        throw new AppError(404, "Admin user not found.", "not_found");
    }
    await auth.setPasswordFor(id, req.body && req.body.password);
    await activity.log(req.admin, "password", "admin", id, "Set a new password for another admin user");
    res.json({ ok: true, message: "Password set. Share it with the person securely." });
}


/* ---------- 11. ACTIVITY LOG ---------- */
async function listActivity(req, res) {
    res.json(Object.assign({ ok: true }, await activity.list(req.query)));
}
async function exportActivity(req, res) {
    const result = await activity.list(Object.assign({}, req.query, { page: 1, perPage: 100 }));
    let items = result.items;
    // Up to 2000 rows: read more pages
    for (let page = 2; page <= 20 && items.length < result.total; page++) {
        const more = await activity.list(Object.assign({}, req.query, { page: page, perPage: 100 }));
        items = items.concat(more.items);
    }
    sendCsv(res, "abi-admin-activity-" + new Date().toISOString().slice(0, 10) + ".csv", items, [
        { key: "created_at", label: "Time" },
        { key: "admin_email", label: "Admin" },
        { key: "action", label: "Action" },
        { key: "entity_type", label: "Item type" },
        { key: "entity_id", label: "Item id" },
        { key: "summary", label: "What happened" }
    ]);
}


/* ---------- 12. PREVIEW (drafts on the real page design) ---------- */
// The real website page asks for an unpublished item with ?preview=1
async function previewPropertyBySlug(req, res) {
    const slug = validate.slug(req.params.slug, "Slug", true);
    const result = await require("../services/admin/common.js").db().from("properties").select("*").eq("slug", slug).maybeSingle();
    if (result.error || !result.data) {
        throw new AppError(404, "Property not found.", "not_found");
    }
    res.json({ ok: true, property: contentStore.propertyFromRow(result.data, 0) });
}
async function previewBlogBySlug(req, res) {
    const slug = validate.slug(req.params.slug, "Slug", true);
    const result = await require("../services/admin/common.js").db().from("blogs").select("*").eq("slug", slug).maybeSingle();
    if (result.error || !result.data) {
        throw new AppError(404, "Blog not found.", "not_found");
    }
    const post = contentStore.blogFromRow(result.data);
    res.json({ ok: true, post: post, related: [] });
}

module.exports = {
    login: login,
    logout: logout,
    me: me,
    changePassword: changePassword,
    updateProfile: updateProfile,
    getDashboard: getDashboard,
    importContent: importContent,
    listProperties: listProperties,
    getProperty: getProperty,
    createProperty: createProperty,
    updateProperty: updateProperty,
    deleteProperty: deleteProperty,
    previewProperty: previewProperty,
    listBlogs: listBlogs,
    getBlog: getBlog,
    createBlog: createBlog,
    updateBlog: updateBlog,
    publishBlog: publishBlog,
    deleteBlog: deleteBlog,
    previewBlog: previewBlog,
    tableHandlers: tableHandlers,
    listEnquiries: listEnquiries,
    getEnquiry: getEnquiry,
    updateEnquiry: updateEnquiry,
    deleteEnquiry: deleteEnquiry,
    exportEnquiries: exportEnquiries,
    listConversations: listConversations,
    getConversation: getConversation,
    exportConversations: exportConversations,
    exportConversation: exportConversation,
    listCustomers: listCustomers,
    getCustomer: getCustomer,
    listUnanswered: listUnanswered,
    updateUnanswered: updateUnanswered,
    deleteUnanswered: deleteUnanswered,
    getSettings: getSettings,
    saveSettings: saveSettings,
    resetSettings: resetSettings,
    listMedia: listMedia,
    siteImages: siteImages,
    uploadMedia: uploadMedia,
    replaceMedia: replaceMedia,
    updateMedia: updateMedia,
    mediaUsage: mediaUsage,
    deleteMedia: deleteMedia,
    listUsers: listUsers,
    createUser: createUser,
    updateUser: updateUser,
    setUserPassword: setUserPassword,
    listActivity: listActivity,
    exportActivity: exportActivity,
    previewPropertyBySlug: previewPropertyBySlug,
    previewBlogBySlug: previewBlogBySlug
};
