/* =====================================================================
   ADMIN: DOCUMENT RECORDS (backend/services/admin/record-documents.admin.js)

   One set of "documents" functions, used twice:
      property_documents   (each property's documentation)
      blog_documents       (each blog's supporting documents)
   makeDocuments({ table, parentColumn, ... }) returns list / create /
   update / remove / checklist for that table. Every query is filtered by
   the parent id, so one property (or blog) can never change another's.

   Status: available / pending / missing / expired.
   "Expired" is also worked out automatically: an "available" document
   whose expiry date has passed is shown and counted as expired.
   ===================================================================== */
const validate = require("../../utils/validate.js");
const AppError = require("../../utils/app-error.js");
const { isMissingTable } = require("../../utils/supabase.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");

const STATUSES = ["available", "pending", "missing", "expired"];

// A clear message when property_blog_records.sql has not been run yet
function recordsFailed(action, error) {
    if (isMissingTable(error)) {
        return new AppError(503, "Documents, units and bookings need a database update: run backend/supabase/property_blog_records.sql in the Supabase SQL Editor.", "records_missing");
    }
    return failed(action, error);
}

// "2026-12-02" -> "2026-12-02"; empty -> null
function dateValue(value, label) {
    const textValue = validate.text(value, label, 10, false);
    if (textValue === "") {
        return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(textValue) || isNaN(new Date(textValue + "T00:00:00Z").getTime())) {
        validate.fail(label, "please use a date like 2026-12-31.");
    }
    return textValue;
}

// Today as "YYYY-MM-DD" (India time is close enough to UTC for a date check)
function today() {
    return new Date().toISOString().slice(0, 10);
}

// The status shown and counted: an available document past its expiry date is "expired"
function effectiveStatus(row) {
    if (row.status === "available" && row.expires_on && row.expires_on < today()) {
        return "expired";
    }
    return row.status;
}

// Admin names for "uploaded by" / "updated by"
async function adminNames() {
    const result = await db().from("admin_users").select("user_id, full_name, email");
    const names = {};
    (result.data || []).forEach(function (row) {
        names[row.user_id] = row.full_name || row.email;
    });
    return names;
}

/* settings: {
     table:        "property_documents",
     parentColumn: "property_id",
     parentTable:  "properties",
     parentLabel:  "Property",
     parentName:   "name" (column with the parent's name, for the activity log),
     categories:   [{ value, label }],
     checklist:    [category values] the standard documents (or [] for none)
   } */
function makeDocuments(settings) {
    const CATEGORY_VALUES = settings.categories.map(function (item) { return item.value; });

    function categoryLabel(value) {
        let label = value;
        settings.categories.forEach(function (item) {
            if (item.value === value) {
                label = item.label;
            }
        });
        return label;
    }

    // The parent (property or blog) must exist; returns its row
    async function parent(parentId) {
        const result = await db().from(settings.parentTable).select("id, " + settings.parentName).eq("id", checkId(parentId)).maybeSingle();
        if (result.error) {
            throw failed("read the " + settings.parentLabel.toLowerCase(), result.error);
        }
        return mustExist(result.data, settings.parentLabel);
    }

    // Checks the form values. existing = the saved row (when editing)
    function clean(input, existing) {
        const row = {};
        row.name = validate.text(input.name, "Document name", 160, true);
        row.category = validate.oneOf(input.category, "Category", CATEGORY_VALUES, "other");
        row.file_url = validate.link(input.fileUrl, "File or link", false);
        row.status = validate.oneOf(input.status, "Status", STATUSES, row.file_url ? "available" : "missing");
        if (row.status === "available" && !row.file_url) {
            validate.fail("Status", "an \"Available\" document needs its file: upload it or paste a link (or choose Pending / Missing).");
        }
        row.expires_on = dateValue(input.expiresOn, "Expiry date");
        row.is_public = validate.boolean(input.isPublic);
        if (row.is_public && !row.file_url) {
            validate.fail("Show on the website", "only a document with a file can be shown on the website.");
        }
        row.notes = validate.text(input.notes, "Notes", 500, false);
        return row;
    }

    // Adds "effectiveStatus", "categoryLabel" and the admin names to each row
    function decorate(rows, names) {
        return rows.map(function (row) {
            return Object.assign({}, row, {
                effectiveStatus: effectiveStatus(row),
                categoryLabel: categoryLabel(row.category),
                uploadedByName: names[row.uploaded_by] || "",
                updatedByName: names[row.updated_by] || ""
            });
        });
    }

    // Counts by status: { total, available, pending, missing, expired }
    function stats(rows) {
        const counts = { total: rows.length, available: 0, pending: 0, missing: 0, expired: 0 };
        rows.forEach(function (row) {
            counts[row.effectiveStatus] = counts[row.effectiveStatus] + 1;
        });
        return counts;
    }

    async function list(parentId) {
        const [result, names] = await Promise.all([
            db().from(settings.table).select("*").eq(settings.parentColumn, checkId(parentId))
                .order("category").order("created_at"),
            adminNames()
        ]);
        if (result.error) {
            throw recordsFailed("list the documents", result.error);
        }
        const rows = decorate(result.data, names);
        return { items: rows, stats: stats(rows) };
    }

    async function get(parentId, documentId) {
        const result = await db().from(settings.table).select("*")
            .eq("id", checkId(documentId)).eq(settings.parentColumn, checkId(parentId)).maybeSingle();
        if (result.error) {
            throw recordsFailed("read the document", result.error);
        }
        return mustExist(result.data, "Document");
    }

    async function create(admin, parentId, input) {
        const owner = await parent(parentId);
        const row = clean(input, null);
        row[settings.parentColumn] = owner.id;
        row.updated_by = admin.user_id;
        if (row.file_url) {
            row.uploaded_by = admin.user_id;
            row.uploaded_at = new Date().toISOString();
        }
        const result = await db().from(settings.table).insert([row]).select("*").single();
        if (result.error) {
            throw recordsFailed("add the document", result.error);
        }
        await afterChange(admin, "create", settings.table, result.data.id,
            "Added document \"" + row.name + "\" to " + settings.parentLabel.toLowerCase() + " \"" + owner[settings.parentName] + "\"");
        return result.data;
    }

    async function update(admin, parentId, documentId, input) {
        const existing = await get(parentId, documentId);
        const row = clean(input, existing);
        row.updated_by = admin.user_id;
        // A new file: it was uploaded now, by this admin
        if (row.file_url && row.file_url !== existing.file_url) {
            row.uploaded_by = admin.user_id;
            row.uploaded_at = new Date().toISOString();
        }
        const result = await db().from(settings.table).update(row)
            .eq("id", existing.id).eq(settings.parentColumn, existing[settings.parentColumn]).select("*").single();
        if (result.error) {
            throw recordsFailed("save the document", result.error);
        }
        await afterChange(admin, "update", settings.table, existing.id, "Updated document \"" + row.name + "\" (" + row.status + ")");
        return result.data;
    }

    async function remove(admin, parentId, documentId) {
        const existing = await get(parentId, documentId);
        const result = await db().from(settings.table).delete()
            .eq("id", existing.id).eq(settings.parentColumn, existing[settings.parentColumn]);
        if (result.error) {
            throw recordsFailed("delete the document", result.error);
        }
        await afterChange(admin, "delete", settings.table, existing.id, "Deleted document \"" + existing.name + "\"");
    }

    /* The standard checklist: adds one "missing" record for every checklist
       category that has no document yet (so the team sees what is still needed).
       Returns how many were added. */
    async function checklist(admin, parentId) {
        const owner = await parent(parentId);
        const current = await db().from(settings.table).select("category").eq(settings.parentColumn, owner.id);
        if (current.error) {
            throw recordsFailed("read the documents", current.error);
        }
        const have = {};
        current.data.forEach(function (row) { have[row.category] = true; });
        const rows = settings.checklist.filter(function (category) { return !have[category]; }).map(function (category) {
            const item = { name: categoryLabel(category), category: category, status: "missing", updated_by: admin.user_id };
            item[settings.parentColumn] = owner.id;
            return item;
        });
        if (rows.length === 0) {
            return 0;
        }
        const result = await db().from(settings.table).insert(rows);
        if (result.error) {
            throw recordsFailed("add the checklist", result.error);
        }
        await afterChange(admin, "create", settings.table, owner.id,
            "Added the document checklist (" + rows.length + " missing) to \"" + owner[settings.parentName] + "\"");
        return rows.length;
    }

    return { list: list, create: create, update: update, remove: remove, checklist: checklist, categories: settings.categories };
}

module.exports = {
    makeDocuments: makeDocuments,
    recordsFailed: recordsFailed,
    dateValue: dateValue,
    effectiveStatus: effectiveStatus,
    STATUSES: STATUSES
};
