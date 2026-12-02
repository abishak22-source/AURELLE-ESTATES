/* =====================================================================
   ADMIN: ENQUIRIES (backend/services/admin/enquiries.admin.js)

   ONLY website enquiry forms: the Contact page and the home page form
   (table "enquiries"). Chatbot data is in conversations.admin.js - the
   two never mix.

      1. HELPERS       website-forms-only rule, shared list filters
      2. LIST + STATS  the Enquiries page (table + dashboard)
      3. ONE ENQUIRY   read, edit details / status / notes, delete
      4. EXPORT        CSV
   ===================================================================== */
const validate = require("../../utils/validate.js");
const AppError = require("../../utils/app-error.js");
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


/* ---------- 1. HELPERS ---------- */

// Website forms only. The chatbot once saved its leads here too; those rows
// mention the "Property Assistant chat". They are moved to the chat tables by
// backend/supabase/separate_enquiries_chats.sql - until then they are hidden.
function websiteFormsOnly(request) {
    return request.or("message.is.null,message.not.ilike.*Property Assistant chat*");
}

function isDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

// The filters shared by the list and the export
function filtered(request, query) {
    request = websiteFormsOnly(request);
    const term = validate.searchTerm(query.search);
    if (term) {
        request = request.or("full_name.ilike.%" + term + "%,email.ilike.%" + term + "%,phone.ilike.%" + term +
            "%,property_interest.ilike.%" + term + "%,message.ilike.%" + term + "%");
    }
    if (query.status && STATUSES.indexOf(query.status) !== -1) {
        request = request.eq("status", query.status);
    }
    if (isDate(query.from)) {
        request = request.gte("created_at", query.from + "T00:00:00");
    }
    if (isDate(query.to)) {
        request = request.lte("created_at", query.to + "T23:59:59");
    }
    return request;
}


/* ---------- 2. LIST + STATS ---------- */

async function list(query) {
    const page = validate.paging(query, 20);
    const request = filtered(db().from("enquiries").select("*", { count: "exact" }), query);
    const result = await request.order("created_at", { ascending: false }).range(page.offset, page.offset + page.limit - 1);
    if (result.error) {
        throw failed("list the enquiries", result.error);
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

// One number for the page dashboard (null if it could not be read)
async function countRows(filter) {
    let request = websiteFormsOnly(db().from("enquiries").select("*", { count: "exact" }).limit(1));
    if (filter) {
        request = filter(request);
    }
    const result = await request;
    if (result.error) {
        return null;
    }
    return result.count;
}

// The small dashboard at the top of the Enquiries page
async function stats() {
    const today = new Date().toISOString().slice(0, 10) + "T00:00:00";
    const jobs = {
        total: countRows(null),
        today: countRows(function (q) { return q.gte("created_at", today); })
    };
    STATUSES.forEach(function (status) {
        jobs[status] = countRows(function (q) { return q.eq("status", status); });
    });
    const names = Object.keys(jobs);
    const values = await Promise.all(names.map(function (name) { return jobs[name]; }));
    const counts = {};
    names.forEach(function (name, index) {
        counts[name] = values[index];
    });
    return { counts: counts };
}


/* ---------- 3. ONE ENQUIRY ---------- */

async function get(id) {
    const request = websiteFormsOnly(db().from("enquiries").select("*").eq("id", checkId(id)));
    const result = await request.maybeSingle();
    if (result.error) {
        throw failed("read the enquiry", result.error);
    }
    return mustExist(result.data, "Enquiry");
}

// The customer's details, checked like the website form does (validate-enquiry.js)
function cleanDetails(changes, existing, row) {
    if (changes.full_name !== undefined) {
        row.full_name = validate.text(changes.full_name, "Name", 80, true);
    }
    if (changes.email !== undefined) {
        row.email = validate.text(changes.email, "Email", 120, false);
        if (row.email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
            validate.fail("Email", "please enter a valid email address.");
        }
    }
    if (changes.phone !== undefined) {
        row.phone = validate.text(changes.phone, "Phone", 25, false);
        const digits = row.phone.replace(/[^0-9]/g, "");
        if (row.phone !== "" && (!/^[0-9+\-\s()]+$/.test(row.phone) || digits.length < 7 || digits.length > 15)) {
            validate.fail("Phone", "please enter a valid phone number.");
        }
    }
    if (changes.property_interest !== undefined) {
        row.property_interest = validate.text(changes.property_interest, "Interested in", 120, false);
    }
    if (changes.message !== undefined) {
        row.message = validate.text(changes.message, "Message", 2000, false);
    }
    // Keep at least one way to reach the customer
    let emailAfter = existing.email || "";
    if (row.email !== undefined) {
        emailAfter = row.email;
    }
    let phoneAfter = existing.phone || "";
    if (row.phone !== undefined) {
        phoneAfter = row.phone;
    }
    if (emailAfter === "" && phoneAfter === "") {
        throw new AppError(400, "Please keep an email or a phone number for this customer.", "invalid_input");
    }
}

// changes: { status, notes } and/or the details { full_name, email, phone, property_interest, message }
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
    cleanDetails(changes, existing, row);
    if (Object.keys(row).length === 0) {
        return existing;
    }
    row.updated_at = new Date().toISOString();

    const result = await db().from("enquiries").update(row).eq("id", existing.id).select("*").single();
    if (result.error) {
        throw failed("save the enquiry", result.error);
    }
    let summary = "Updated enquiry from " + (result.data.full_name || result.data.email);
    if (row.status && row.status !== existing.status) {
        summary += " (status: " + existing.status + " -> " + row.status + ")";
    }
    if (changes.full_name !== undefined || changes.email !== undefined || changes.phone !== undefined) {
        summary += " (details edited)";
    }
    await afterChange(admin, "update", "enquiry", id, summary);
    return result.data;
}

async function remove(admin, id) {
    const existing = await get(id);   // also makes sure it is a website enquiry
    const result = await db().from("enquiries").delete().eq("id", existing.id).select("id, full_name, email").maybeSingle();
    if (result.error) {
        throw failed("delete the enquiry", result.error);
    }
    mustExist(result.data, "Enquiry");
    await afterChange(admin, "delete", "enquiry", id, "Deleted enquiry from " + (result.data.full_name || result.data.email));
}


/* ---------- 4. EXPORT ---------- */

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
    websiteFormsOnly: websiteFormsOnly,
    list: list,
    stats: stats,
    get: get,
    update: update,
    remove: remove,
    exportRows: exportRows
};
