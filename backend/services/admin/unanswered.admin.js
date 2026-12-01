/* =====================================================================
   ADMIN: UNANSWERED QUESTIONS (backend/services/admin/unanswered.admin.js)
   Questions the chatbot could not answer from the website data (saved by
   services/chatbot-insights.service.js). The team reads them, then adds an
   FAQ or a property detail, and marks the question resolved.
   reason: unknown        about homes, but no answer in the data
           missing_detail a detail of one home is missing (parking, floor...)
           off_topic      not about homes at all
           ai_unknown     the AI said it could not answer
   ===================================================================== */
const validate = require("../../utils/validate.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");

const STATUSES = ["open", "resolved", "dismissed"];
const REASONS = ["unknown", "missing_detail", "off_topic", "ai_unknown"];

async function list(query) {
    const page = validate.paging(query, 25);
    let request = db().from("chatbot_unanswered").select("*", { count: "exact" });
    if (STATUSES.indexOf(query.status) !== -1) {
        request = request.eq("status", query.status);
    }
    if (REASONS.indexOf(query.reason) !== -1) {
        request = request.eq("reason", query.reason);
    }
    const term = validate.searchTerm(query.search);
    if (term) {
        request = request.or("question.ilike.%" + term + "%,property_slug.ilike.%" + term + "%");
    }
    const result = await request.order("created_at", { ascending: false }).range(page.offset, page.offset + page.limit - 1);
    if (result.error) {
        throw failed("list the unanswered questions", result.error);
    }
    // Show the home's name next to its slug
    const names = {};
    require("../content-store.service.js").getProperties().forEach(function (home) {
        names[home.slug] = home.name;
    });
    result.data.forEach(function (row) {
        row.property_name = names[row.property_slug] || "";
    });
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

// changes: { status, resolutionNote, faqId }
async function update(admin, id, changes) {
    const existing = await db().from("chatbot_unanswered").select("*").eq("id", checkId(id)).maybeSingle();
    if (existing.error) {
        throw failed("read the question", existing.error);
    }
    mustExist(existing.data, "Question");
    const row = {};
    if (changes.status !== undefined) {
        row.status = validate.oneOf(changes.status, "Status", STATUSES, existing.data.status);
        if (row.status === "open") {
            row.resolved_at = null;
            row.resolved_by = null;
        } else {
            row.resolved_at = new Date().toISOString();
            row.resolved_by = admin.user_id;
        }
    }
    if (changes.resolutionNote !== undefined) {
        row.resolution_note = validate.text(changes.resolutionNote, "Note", 1000, false);
    }
    if (changes.faqId) {
        row.faq_id = checkId(changes.faqId);
    }
    const result = await db().from("chatbot_unanswered").update(row).eq("id", existing.data.id).select("*").single();
    if (result.error) {
        throw failed("save the question", result.error);
    }
    await afterChange(admin, "update", "unanswered", id, "Marked chatbot question as " + (row.status || existing.data.status) +
        ": \"" + existing.data.question.slice(0, 80) + "\"");
    return result.data;
}

async function remove(admin, id) {
    const result = await db().from("chatbot_unanswered").delete().eq("id", checkId(id)).select("id, question").maybeSingle();
    if (result.error) {
        throw failed("delete the question", result.error);
    }
    mustExist(result.data, "Question");
    await afterChange(admin, "delete", "unanswered", id, "Deleted chatbot question \"" + result.data.question.slice(0, 80) + "\"");
}

// Number of open questions (dashboard). null when the table is not set up yet.
async function openCount() {
    const result = await db().from("chatbot_unanswered").select("id", { count: "exact" }).eq("status", "open").limit(1);
    if (result.error) {
        return null;
    }
    return result.count;
}

module.exports = {
    STATUSES: STATUSES,
    REASONS: REASONS,
    list: list,
    update: update,
    remove: remove,
    openCount: openCount
};
