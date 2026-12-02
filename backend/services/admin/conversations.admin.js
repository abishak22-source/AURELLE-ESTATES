/* =====================================================================
   ADMIN: CHAT CONVERSATIONS (backend/services/admin/conversations.admin.js)

   ONLY chatbot data: the tables customers, conversations, chat_messages
   and chat_contact_requests (through the view admin_conversation_list).
   Website enquiries are in enquiries.admin.js - the two never mix.

      1. HELPERS          setup message, the shared list filters
      2. LIST + STATS     the Chat conversations page (table + dashboard)
      3. ONE CHAT         visitor details, every message, contact requests
      4. MANAGE           follow-up status + internal notes (no delete:
                          chat history is kept permanently)
      5. EXPORT           CSV of the list, or of one chat
      6. CONTACT REQUESTS the contact / site visit forms sent inside the chat
      7. CUSTOMERS        people who gave their name + phone in the chat
   ===================================================================== */
const validate = require("../../utils/validate.js");
const AppError = require("../../utils/app-error.js");
const { isMissingTable } = require("../../utils/supabase.js");
const activity = require("../activity.service.js");
const { db, failed } = require("./common.js");

const STATUSES = ["new", "contacted", "follow_up", "converted", "closed"];
// "Lead" filter on the list page
const LEAD_FILTERS = ["contact", "site_visit", "anonymous"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXPORT_COLUMNS = [
    { key: "started_at", label: "Started" },
    { key: "last_message_at", label: "Last message" },
    { key: "customer_name", label: "Visitor name" },
    { key: "customer_phone", label: "Phone" },
    { key: "customer_email", label: "Email" },
    { key: "budget", label: "Budget" },
    { key: "property_type", label: "Property type" },
    { key: "location", label: "Location" },
    { key: "message_count", label: "Messages" },
    { key: "site_visit_requested", label: "Site visit requested" },
    { key: "status", label: "Status" },
    { key: "notes", label: "Internal notes" },
    { key: "page_url", label: "Page" }
];
const MESSAGE_EXPORT_COLUMNS = [
    { key: "seq", label: "#" },
    { key: "created_at", label: "Time" },
    { key: "role", label: "Who" },
    { key: "content", label: "Message" },
    { key: "source", label: "Answered by" }
];


/* ---------- 1. HELPERS ---------- */

// Missing column/table = separate_enquiries_chats.sql was not run yet: say exactly what to do
function chatFailed(action, error) {
    if (isMissingTable(error) || error.code === "42501") {
        return new AppError(503, "This needs one database update: run backend/supabase/separate_enquiries_chats.sql " +
            "in Supabase > SQL Editor, then reload this page.", "table_missing");
    }
    return failed(action, error);
}

function checkConversationId(id) {
    const value = String(id || "");
    if (!UUID.test(value)) {
        throw new AppError(404, "Conversation not found.", "not_found");
    }
    return value;
}

function isDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

// Conversations whose MESSAGES contain the search text (max 300)
async function conversationIdsWithText(term) {
    const result = await db().from("chat_messages").select("conversation_id").ilike("content", "%" + term + "%").limit(300);
    if (result.error) {
        throw chatFailed("search the messages", result.error);
    }
    const ids = [];
    result.data.forEach(function (row) {
        if (ids.indexOf(row.conversation_id) === -1) {
            ids.push(row.conversation_id);
        }
    });
    return ids;
}

// The filters shared by the list and the export:
//   search (visitor details OR any message), status, lead, from, to, customerId
// Returns { request } - wrapped in an object on purpose: a Supabase request
// returned straight from an async function would be run too early.
async function filtered(request, query) {
    const term = validate.searchTerm(query.search);
    if (term) {
        const ids = await conversationIdsWithText(term);
        let filter = "customer_name.ilike.%" + term + "%,customer_phone.ilike.%" + term + "%,location.ilike.%" + term +
            "%,budget.ilike.%" + term + "%,property_type.ilike.%" + term + "%";
        if (ids.length > 0) {
            filter += ",conversation_id.in.(" + ids.join(",") + ")";
        }
        request = request.or(filter);
    }
    if (query.status && STATUSES.indexOf(query.status) !== -1) {
        request = request.eq("status", query.status);
    }
    if (query.lead === "contact") {
        request = request.not("customer_phone", "is", null).neq("customer_phone", "");
    } else if (query.lead === "site_visit") {
        request = request.eq("site_visit_requested", true);
    } else if (query.lead === "anonymous") {
        request = request.or("customer_phone.is.null,customer_phone.eq.");
    }
    if (isDate(query.from)) {
        request = request.gte("started_at", query.from + "T00:00:00");
    }
    if (isDate(query.to)) {
        request = request.lte("started_at", query.to + "T23:59:59");
    }
    if (query.customerId && UUID.test(String(query.customerId))) {
        request = request.eq("customer_id", query.customerId);
    }
    return { request: request };
}


/* ---------- 2. LIST + STATS ---------- */

async function list(query) {
    const page = validate.paging(query, 20);
    const built = await filtered(db().from("admin_conversation_list").select("*", { count: "exact" }), query);
    const result = await built.request
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .range(page.offset, page.offset + page.limit - 1);
    if (result.error) {
        throw chatFailed("list the conversations", result.error);
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

// One number for the page dashboard (null when the column/table is missing)
async function countRows(table, filter) {
    let request = db().from(table).select("*", { count: "exact" }).limit(1);
    if (filter) {
        request = filter(request);
    }
    const result = await request;
    if (result.error) {
        return null;
    }
    return result.count;
}

// The small dashboard at the top of the Chat conversations page
async function stats() {
    const today = new Date().toISOString().slice(0, 10) + "T00:00:00";
    const jobs = {
        total: countRows("conversations"),
        today: countRows("conversations", function (q) { return q.gte("started_at", today); }),
        withContact: countRows("conversations", function (q) { return q.not("customer_id", "is", null); }),
        siteVisits: countRows("conversations", function (q) { return q.eq("site_visit_requested", true); }),
        contactRequests: countRows("chat_contact_requests")
    };
    STATUSES.forEach(function (status) {
        jobs[status] = countRows("conversations", function (q) { return q.eq("status", status); });
    });
    const names = Object.keys(jobs);
    const values = await Promise.all(names.map(function (name) { return jobs[name]; }));
    const counts = {};
    names.forEach(function (name, index) {
        counts[name] = values[index];
    });
    // No status numbers = the database update was not run yet
    let setupNeeded = false;
    if (counts.new === null) {
        setupNeeded = true;
    }
    return { counts: counts, setupNeeded: setupNeeded };
}


/* ---------- 3. ONE CHAT ----------
   { conversation, messages, requests, otherChats } */
async function get(id) {
    const conversationId = checkConversationId(id);
    const found = await db().from("admin_conversation_list").select("*").eq("conversation_id", conversationId).maybeSingle();
    if (found.error) {
        throw chatFailed("read the conversation", found.error);
    }
    if (!found.data) {
        throw new AppError(404, "Conversation not found.", "not_found");
    }
    const conversation = found.data;

    const messages = await db().from("chat_messages")
        .select("seq, role, content, source, metadata, sent_at, created_at")
        .eq("conversation_id", conversationId)
        .order("seq", { ascending: true });
    if (messages.error) {
        throw chatFailed("read the messages", messages.error);
    }

    // Contact / site visit forms sent in this chat (empty until the SQL update is run)
    let requests = [];
    const requestResult = await db().from("chat_contact_requests").select("*")
        .eq("conversation_id", conversationId).order("created_at", { ascending: true });
    if (!requestResult.error) {
        requests = requestResult.data;
    }

    // Other chats by the same customer (same phone number)
    let otherChats = [];
    if (conversation.customer_id) {
        const others = await db().from("admin_conversation_list")
            .select("conversation_id, started_at, message_count")
            .eq("customer_id", conversation.customer_id)
            .neq("conversation_id", conversationId)
            .order("started_at", { ascending: false })
            .limit(20);
        if (!others.error) {
            otherChats = others.data;
        }
    }
    return { conversation: conversation, messages: messages.data, requests: requests, otherChats: otherChats };
}


/* ---------- 4. MANAGE: status + internal notes ----------
   changes: { status, notes }. The messages themselves are never changed. */
async function update(admin, id, changes) {
    const existing = (await get(id)).conversation;
    const row = { updated_at: new Date().toISOString() };
    if (changes.status !== undefined) {
        row.status = validate.oneOf(changes.status, "Status", STATUSES, existing.status || "new");
        if (row.status === "contacted" && !existing.contacted_at) {
            row.contacted_at = new Date().toISOString();
        }
    }
    if (changes.notes !== undefined) {
        row.notes = validate.text(changes.notes, "Internal notes", 5000, false);
    }
    const result = await db().from("conversations").update(row).eq("id", existing.conversation_id).select("id").single();
    if (result.error) {
        throw chatFailed("save the conversation", result.error);
    }
    let summary = "Updated chat with " + (existing.customer_name || "a visitor");
    if (row.status && row.status !== existing.status) {
        summary += " (status: " + (existing.status || "new") + " -> " + row.status + ")";
    }
    await activity.log(admin, "update", "conversation", existing.conversation_id, summary);
    return (await get(existing.conversation_id)).conversation;
}


/* ---------- 5. EXPORT ---------- */

// Up to 5000 conversations that match the same filters as the list
async function exportRows(query) {
    const built = await filtered(db().from("admin_conversation_list").select("*"), query);
    const result = await built.request.order("last_message_at", { ascending: false, nullsFirst: false }).limit(5000);
    if (result.error) {
        throw chatFailed("export the conversations", result.error);
    }
    return result.data;
}

// Every message of one chat
async function exportMessages(id) {
    return (await get(id)).messages;
}


/* ---------- 6. CONTACT REQUESTS (forms sent inside the chat) ----------
   query: search, type (lead / enquiry / site_visit), from, to, page */
const REQUEST_TYPES = ["lead", "enquiry", "site_visit"];

async function listRequests(query) {
    const page = validate.paging(query, 20);
    let request = db().from("chat_contact_requests").select("*", { count: "exact" });
    const term = validate.searchTerm(query.search);
    if (term) {
        request = request.or("full_name.ilike.%" + term + "%,email.ilike.%" + term + "%,phone.ilike.%" + term +
            "%,property_interest.ilike.%" + term + "%,message.ilike.%" + term + "%");
    }
    if (REQUEST_TYPES.indexOf(query.type) !== -1) {
        request = request.eq("request_type", query.type);
    }
    if (isDate(query.from)) {
        request = request.gte("created_at", query.from + "T00:00:00");
    }
    if (isDate(query.to)) {
        request = request.lte("created_at", query.to + "T23:59:59");
    }
    const result = await request.order("created_at", { ascending: false }).range(page.offset, page.offset + page.limit - 1);
    if (result.error) {
        throw chatFailed("list the chat contact requests", result.error);
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}


/* ---------- 7. CUSTOMERS (name + phone given in the chat) ---------- */

async function listCustomers(query) {
    const page = validate.paging(query, 20);
    let request = db().from("customers")
        .select("id, full_name, phone, email, created_at, last_seen_at", { count: "exact" })
        .order("last_seen_at", { ascending: false })
        .range(page.offset, page.offset + page.limit - 1);
    const term = validate.searchTerm(query.search);
    if (term) {
        const digits = term.replace(/[^0-9]/g, "");
        let filter = "full_name.ilike.%" + term + "%";
        if (digits) {
            filter += ",phone_normalized.ilike.%" + digits + "%";
        }
        request = request.or(filter);
    }
    const result = await request;
    if (result.error) {
        throw chatFailed("list the customers", result.error);
    }
    return { total: result.count, page: page.page, perPage: page.limit, items: result.data };
}

async function getCustomer(id) {
    const customerId = String(id || "");
    if (!UUID.test(customerId)) {
        throw new AppError(404, "Customer not found.", "not_found");
    }
    const customer = await db().from("customers").select("*").eq("id", customerId).maybeSingle();
    if (customer.error) {
        throw chatFailed("read the customer", customer.error);
    }
    if (!customer.data) {
        throw new AppError(404, "Customer not found.", "not_found");
    }
    const chats = await list({ customerId: customerId, perPage: 100 });
    return { customer: customer.data, conversations: chats.items };
}

module.exports = {
    STATUSES: STATUSES,
    LEAD_FILTERS: LEAD_FILTERS,
    REQUEST_TYPES: REQUEST_TYPES,
    EXPORT_COLUMNS: EXPORT_COLUMNS,
    MESSAGE_EXPORT_COLUMNS: MESSAGE_EXPORT_COLUMNS,
    list: list,
    stats: stats,
    get: get,
    update: update,
    exportRows: exportRows,
    exportMessages: exportMessages,
    listRequests: listRequests,
    listCustomers: listCustomers,
    getCustomer: getCustomer
};
