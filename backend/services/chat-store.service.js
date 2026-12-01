/* =====================================================================
   CHAT STORE SERVICE (backend/services/chat-store.service.js)

   Saves every chatbot conversation in Supabase, message by message.
   Tables (created by backend/supabase/chat_database.sql):
      customers      -> conversations -> chat_messages

      saveLead(lead)            name + phone: find or create the customer,
                                link them to the conversation
      saveMessages(batch)       one or more new messages, in order (seq)
      listConversations(opts)   admin: newest conversations first
      getConversation(id)       admin: one conversation with all messages
      listCustomers(opts)       admin: customers, newest first
      getCustomer(id)           admin: one customer and their conversations

   Only the server uses the secret Supabase key (backend/.env); the
   website never sees it.
   ===================================================================== */
const { createClient } = require("@supabase/supabase-js");
const config = require("../config");
const AppError = require("../utils/app-error.js");

let supabase = null;
if (config.supabase.isConfigured) {
    supabase = createClient(config.supabase.url, config.supabase.serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
    });
}

function database() {
    if (!supabase) {
        throw new AppError(503, "Chat storage is not configured on this server.", "db_not_configured");
    }
    return supabase;
}

// A database error -> a clear message in the server console, a safe message for visitors
function failed(action, error) {
    console.error("Chat storage: could not " + action + ":", error.code || "", error.message);
    if (error.code === "PGRST205" || error.code === "42P01") {
        console.error("Chat storage: the tables are missing. Run backend/supabase/chat_database.sql in the Supabase SQL Editor.");
    }
    if (error.code === "42501") {
        console.error("Chat storage: permission denied. Run backend/supabase/chat_database.sql again (it grants access to the server key).");
    }
    return new AppError(500, "We could not save the chat right now.", "chat_store_failed");
}

// "+91 98765 43210" -> "919876543210". A 10-digit Indian mobile gets 91 in front.
function normalizePhone(phone) {
    let digits = String(phone).replace(/[^0-9]/g, "");
    if (digits.length === 11 && digits.charAt(0) === "0") {
        digits = digits.slice(1);
    }
    if (digits.length === 10) {
        digits = "91" + digits;
    }
    return digits;
}


/* ---------- CONVERSATIONS ---------- */

// Returns the conversation id for a session, creating the conversation the first time
async function ensureConversation(sessionId, details) {
    const db = database();
    const existing = await db.from("conversations").select("id").eq("session_id", sessionId).maybeSingle();
    if (existing.error) {
        throw failed("read the conversation", existing.error);
    }
    if (existing.data) {
        return existing.data.id;
    }

    const row = {
        session_id: sessionId,
        page_url: (details && details.pageUrl) || "",
        user_agent: (details && details.userAgent) || ""
    };
    // ignoreDuplicates: if two requests arrive at the same moment, only one row is made
    const created = await db.from("conversations").upsert(row, { onConflict: "session_id", ignoreDuplicates: true });
    if (created.error) {
        throw failed("start the conversation", created.error);
    }
    const again = await db.from("conversations").select("id").eq("session_id", sessionId).single();
    if (again.error) {
        throw failed("read the new conversation", again.error);
    }
    return again.data.id;
}


/* ---------- CUSTOMERS (name + phone) ---------- */

async function saveLead(lead) {
    const db = database();
    const phoneNormalized = normalizePhone(lead.phone);
    const now = new Date().toISOString();

    // 1. Find the customer by phone number, or create them.
    //    A returning customer keeps the same row; their name is updated.
    const customerRow = {
        full_name: lead.name,
        phone: lead.phone,
        phone_normalized: phoneNormalized,
        updated_at: now,
        last_seen_at: now
    };
    if (lead.email) {
        customerRow.email = lead.email;   // only when given, so an empty value never wipes a saved email
    }
    const customer = await db.from("customers")
        .upsert(customerRow, { onConflict: "phone_normalized" })
        .select("id")
        .single();
    if (customer.error) {
        throw failed("save the customer", customer.error);
    }

    // 2. Link the customer to this conversation (a new conversation is never merged with an old one)
    const conversationId = await ensureConversation(lead.sessionId, lead);
    const update = {
        customer_id: customer.data.id,
        customer_name: lead.name,
        customer_phone: lead.phone
    };
    if (lead.budget) update.budget = lead.budget;
    if (lead.propertyType) update.property_type = lead.propertyType;
    if (lead.location) update.location = lead.location;

    const linked = await db.from("conversations").update(update).eq("id", conversationId);
    if (linked.error) {
        throw failed("link the customer to the conversation", linked.error);
    }
    return { customerId: customer.data.id, conversationId: conversationId };
}


/* ---------- MESSAGES ---------- */

async function saveMessages(batch) {
    const db = database();
    const conversationId = await ensureConversation(batch.sessionId, batch);

    const rows = batch.messages.map(function (message) {
        return {
            conversation_id: conversationId,
            seq: message.seq,
            role: message.role,
            content: message.content,
            source: message.source,
            metadata: message.metadata,
            sent_at: message.sentAt
        };
    });

    // Saved in seq order; a message that was already saved (a retry) is skipped, never duplicated
    const saved = await db.from("chat_messages")
        .upsert(rows, { onConflict: "conversation_id,seq", ignoreDuplicates: true });
    if (saved.error) {
        throw failed("save the messages", saved.error);
    }
    return {
        conversationId: conversationId,
        savedSeqs: rows.map(function (row) { return row.seq; })
    };
}


/* ---------- ADMIN: READ EVERYTHING BACK ---------- */

async function listConversations(options) {
    const db = database();
    let query = db.from("admin_conversation_list")
        .select("*", { count: "exact" })
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .range(options.offset, options.offset + options.limit - 1);
    if (options.customerId) {
        query = query.eq("customer_id", options.customerId);
    }
    // Dates (admin panel filter): year-month-day
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(options.from || ""))) {
        query = query.gte("started_at", options.from + "T00:00:00");
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(options.to || ""))) {
        query = query.lte("started_at", options.to + "T23:59:59");
    }
    // Search: the visitor's name, phone, area or budget, OR any message text
    if (options.search) {
        const term = String(options.search).replace(/[%,()*\\:"']/g, " ").trim().slice(0, 80);
        if (term) {
            const inMessages = await db.from("chat_messages").select("conversation_id").ilike("content", "%" + term + "%").limit(300);
            if (inMessages.error) {
                throw failed("search the messages", inMessages.error);
            }
            const ids = [];
            inMessages.data.forEach(function (row) {
                if (ids.indexOf(row.conversation_id) === -1) {
                    ids.push(row.conversation_id);
                }
            });
            let filter = "customer_name.ilike.%" + term + "%,customer_phone.ilike.%" + term + "%,location.ilike.%" + term +
                "%,budget.ilike.%" + term + "%,property_type.ilike.%" + term + "%";
            if (ids.length > 0) {
                filter += ",conversation_id.in.(" + ids.join(",") + ")";
            }
            query = query.or(filter);
        }
    }
    const result = await query;
    if (result.error) {
        throw failed("list the conversations", result.error);
    }
    return { total: result.count, conversations: result.data };
}

async function getConversation(conversationId) {
    const db = database();
    const conversation = await db.from("admin_conversation_list").select("*").eq("conversation_id", conversationId).maybeSingle();
    if (conversation.error) {
        throw failed("read the conversation", conversation.error);
    }
    if (!conversation.data) {
        throw new AppError(404, "Conversation not found.", "not_found");
    }
    const messages = await db.from("chat_messages")
        .select("seq, role, content, source, metadata, sent_at, created_at")
        .eq("conversation_id", conversationId)
        .order("seq", { ascending: true });
    if (messages.error) {
        throw failed("read the messages", messages.error);
    }
    return { conversation: conversation.data, messages: messages.data };
}

async function listCustomers(options) {
    const db = database();
    let query = db.from("customers")
        .select("id, full_name, phone, email, created_at, last_seen_at", { count: "exact" })
        .order("last_seen_at", { ascending: false })
        .range(options.offset, options.offset + options.limit - 1);
    if (options.search) {
        const term = options.search.replace(/[%,()]/g, "");
        query = query.or("full_name.ilike.%" + term + "%,phone_normalized.ilike.%" + term.replace(/[^0-9]/g, "") + "%");
    }
    const result = await query;
    if (result.error) {
        throw failed("list the customers", result.error);
    }
    return { total: result.count, customers: result.data };
}

async function getCustomer(customerId) {
    const db = database();
    const customer = await db.from("customers").select("*").eq("id", customerId).maybeSingle();
    if (customer.error) {
        throw failed("read the customer", customer.error);
    }
    if (!customer.data) {
        throw new AppError(404, "Customer not found.", "not_found");
    }
    const conversations = await listConversations({ customerId: customerId, offset: 0, limit: 100 });
    return { customer: customer.data, conversations: conversations.conversations };
}

// Lets the automated test swap in a pretend database
function setDatabaseForTests(testDatabase) {
    supabase = testDatabase;
}

module.exports = {
    saveLead: saveLead,
    saveMessages: saveMessages,
    listConversations: listConversations,
    getConversation: getConversation,
    listCustomers: listCustomers,
    getCustomer: getCustomer,
    normalizePhone: normalizePhone,
    setDatabaseForTests: setDatabaseForTests
};
