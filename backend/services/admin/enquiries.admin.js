/* =====================================================================
   ADMIN: ENQUIRIES (backend/services/admin/enquiries.admin.js)
   The enquiries from the Contact page, the home page form and the chatbot
   (the existing "enquiries" table). Search, filter, follow-up status,
   internal notes, delete and CSV export.
   ===================================================================== */
const validate = require("../../utils/validate.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");

const STATUSES = ["new", "contacted", "follow_up", "converted", "closed"];
const EXPORT_COLUMNS = [
    { key: "created_at", label: "Date" },
    { key: "full_name", label: "Name" },
    { key: "email", label: "Email" },
    { key: "phone", label: "Phone" },
    { key: "property_interest", label: "Interested in" },
    { key: "message", label: "Message" },
    { key: "status", label: "Status" },
    { key: "notes", label: "Internal notes" },
    { key: "contacted_at", label: "Contacted on" }
];

// The filters shared by the list and the export
function filtered(request, query) {
    const term = validate.searchTerm(query.search);
    if (term) {
        request = request.or("full_name.ilike.%" + term + "%,email.ilike.%" + term + "%,phone.ilike.%" + term +
            "%,property_interest.ilike.%" + term + "%,message.ilike.%" + term + "%");
    }
    if (query.status && STATUSES.indexOf(query.status) !== -1) {
        request = request.eq("status", query.status);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(query.from || ""))) {
        request = request.gte("created_at", query.from + "T00:00:00");
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(query.to || ""))) {
        request = request.lte("created_at", query.to + "T23:59:59");
    }
    return request;
}

async function list(query) {
    const page = validate.paging(query, 20);
    const request = filtered(db().from("enquiries").select("*", { count: "exact" }), query);
    const result = await request.order("created_at", { ascending: false }).range(page.offset, page.offset + page.limit - 1);
    if (result.error) {
        throw failed("list the enquiries", result.error);
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

async function get(id) {
    const result = await db().from("enquiries").select("*").eq("id", checkId(id)).maybeSingle();
    if (result.error) {
        throw failed("read the enquiry", result.error);
    }
    return mustExist(result.data, "Enquiry");
}

// changes: { status, notes }
async function update(admin, id, changes) {
    const existing = await get(id);
    const row = {};
    if (changes.status !== undefined) {
        row.status = validate.oneOf(changes.status, "Status", STATUSES, existing.status);
        if (row.status === "contacted" && !existing.contacted_at) {
            row.contacted_at = new Date().toISOString();
        }
    }
    if (changes.notes !== undefined) {
        row.notes = validate.text(changes.notes, "Internal notes", 5000, false);
    }
    const result = await db().from("enquiries").update(row).eq("id", existing.id).select("*").single();
    if (result.error) {
        throw failed("save the enquiry", result.error);
    }
    let summary = "Updated enquiry from " + (existing.full_name || existing.email);
    if (row.status && row.status !== existing.status) {
        summary += " (status: " + existing.status + " -> " + row.status + ")";
    }
    await afterChange(admin, "update", "enquiry", id, summary);
    return result.data;
}

async function remove(admin, id) {
    const result = await db().from("enquiries").delete().eq("id", checkId(id)).select("id, full_name, email").maybeSingle();
    if (result.error) {
        throw failed("delete the enquiry", result.error);
    }
    mustExist(result.data, "Enquiry");
    await afterChange(admin, "delete", "enquiry", id, "Deleted enquiry from " + (result.data.full_name || result.data.email));
}

// Up to 5000 enquiries that match the same filters as the list
async function exportRows(query) {
    const request = filtered(db().from("enquiries").select("*"), query);
    const result = await request.order("created_at", { ascending: false }).limit(5000);
    if (result.error) {
        throw failed("export the enquiries", result.error);
    }
    return result.data;
}

module.exports = {
    STATUSES: STATUSES,
    EXPORT_COLUMNS: EXPORT_COLUMNS,
    list: list,
    get: get,
    update: update,
    remove: remove,
    exportRows: exportRows
};
