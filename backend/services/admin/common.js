/* =====================================================================
   ADMIN SHARED HELPERS (backend/services/admin/common.js)
   Small helpers every admin service uses.
      db()            the database, or a clear 503 error if it is not set up
      failed()        turns a Supabase error into a friendly AppError
      afterChange()   after every change: write the activity log and
                      refresh the website content (so it shows straight away)
      checkId()       ids must look like a uuid or a number
   ===================================================================== */
const { database, isMissingTable } = require("../../utils/supabase.js");
const AppError = require("../../utils/app-error.js");
const activity = require("../activity.service.js");
const contentStore = require("../content-store.service.js");

function db() {
    const client = database();
    if (!client) {
        throw new AppError(503, "Supabase is not set up on the server (backend/.env).", "db_not_configured");
    }
    return client;
}

// action: what we tried, e.g. "save the home"
function failed(action, error) {
    if (isMissingTable(error)) {
        return new AppError(503, "This part of the admin panel needs its database table. Run the SQL files in backend/supabase/ (see README).", "table_missing");
    }
    if (error.code === "23505") {
        return new AppError(409, "That web address (slug) or name is already used. Please choose another one.", "duplicate");
    }
    if (error.code === "23503") {
        return new AppError(400, "This item is linked to another one (for example a category that is still in use).", "in_use");
    }
    if (error.code === "23514" || error.code === "22P02" || error.code === "22007") {
        return new AppError(400, "One of the values is not allowed: " + error.message, "invalid_input");
    }
    console.error("Admin: could not " + action + ":", error.message);
    return new AppError(500, "Could not " + action + ". Please try again.", "db_error");
}

async function afterChange(admin, action, entityType, entityId, summary, details) {
    await activity.log(admin, action, entityType, entityId, summary, details);
    await contentStore.refresh();
}

function checkId(id) {
    const value = String(id || "");
    if (!/^[0-9a-f-]{1,40}$/i.test(value)) {
        throw new AppError(404, "Not found.", "not_found");
    }
    return value;
}

// Throws a 404 when a single-row query found nothing
function mustExist(data, label) {
    if (!data) {
        throw new AppError(404, label + " not found.", "not_found");
    }
    return data;
}

module.exports = {
    db: db,
    failed: failed,
    afterChange: afterChange,
    checkId: checkId,
    mustExist: mustExist
};
