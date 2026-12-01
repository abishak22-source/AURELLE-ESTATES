/* =====================================================================
   ADMIN ACTIVITY LOG (backend/services/activity.service.js)

   Every change made in the admin panel is written to the
   admin_activity_logs table: who, what, which item and when.
   Writing the log never stops the real change: if the log fails, the
   problem is only printed in the server window.
   ===================================================================== */
const { database } = require("../utils/supabase.js");
const AppError = require("../utils/app-error.js");
const validate = require("../utils/validate.js");

// action: "create", "update", "delete", "login", ...   entityType: "property", "blog", ...
async function log(admin, action, entityType, entityId, summary, details) {
    const db = database();
    if (!db || !admin) {
        return;
    }
    try {
        const result = await db.from("admin_activity_logs").insert([{
            admin_user_id: admin.user_id || null,
            admin_email: admin.email || "",
            action: String(action).slice(0, 40),
            entity_type: String(entityType || "").slice(0, 40),
            entity_id: String(entityId || "").slice(0, 120),
            summary: String(summary || "").slice(0, 300),
            details: details || {}
        }]);
        if (result.error) {
            console.warn("Activity log not saved: " + result.error.message);
        }
    } catch (error) {
        console.warn("Activity log not saved: " + error.message);
    }
}

async function list(query) {
    const db = database();
    const page = validate.paging(query, 30);
    let request = db.from("admin_activity_logs").select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(page.offset, page.offset + page.limit - 1);
    if (query.entityType) {
        request = request.eq("entity_type", validate.searchTerm(query.entityType));
    }
    const term = validate.searchTerm(query.search);
    if (term) {
        request = request.or("summary.ilike.%" + term + "%,admin_email.ilike.%" + term + "%");
    }
    const result = await request;
    if (result.error) {
        throw new AppError(500, "Could not read the activity log: " + result.error.message, "db_error");
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

module.exports = {
    log: log,
    list: list
};
