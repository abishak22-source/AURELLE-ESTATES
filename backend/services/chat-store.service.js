/* =====================================================================
   CHAT STORE SERVICE (backend/services/chat-store.service.js)

   Saves every chatbot conversation in Supabase, message by message.
   Chat data is kept COMPLETELY apart from website enquiries: nothing
   here ever writes to the "enquiries" table.
   Tables (backend/supabase/chat_database.sql + separate_enquiries_chats.sql):
      customers      -> conversations -> chat_messages
                                      -> chat_contact_requests

      saveLead(lead)                 name + phone: find or create the customer,
                                     link them to the conversation
      saveMessages(batch)            one or more new messages, in order (seq)
      saveContactRequest(contact)    the contact / site visit form inside the chat

   Reading conversations back (admin panel) is in
   services/admin/conversations.admin.js.

   Only the server uses the secret Supabase key (backend/.env); the
   website never sees it.
   ===================================================================== */
const { createClient } = require("@supabase/supabase-js");
const config = require("../config");
const AppError = require("../utils/app-error.js");
const { isMissingTable } = require("../utils/supabase.js");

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

// The newer columns/table come from separate_enquiries_chats.sql. Until that file
// is run, saving them is skipped (the chat itself keeps working) and this hint is
// printed once in the server window.
let warnedSetup = false;
function setupMissing(error) {
    if (!isMissingTable(error)) {
        return false;
    }
    if (!warnedSetup) {
        warnedSetup = true;
        console.warn("Chat storage: run backend/supabase/separate_enquiries_chats.sql in Supabase > SQL Editor " +
            "to save chat contact requests, emails and conversation status.");
    }
    return true;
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


/* ---------- 1. CONVERSATIONS ---------- */

// Returns the conversation row { id, customer_id } for a session,
// creating the conversation the first time
async function findOrCreateConversation(sessionId, details) {
    const db = database();
    const existing = await db.from("conversations").select("id, customer_id").eq("session_id", sessionId).maybeSingle();
    if (existing.error) {
        throw failed("read the conversation", existing.error);
    }
    if (existing.data) {
        return existing.data;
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
    const again = await db.from("conversations").select("id, customer_id").eq("session_id", sessionId).single();
    if (again.error) {
        throw failed("read the new conversation", again.error);
    }
    return again.data;
}

// Saves the newer conversation columns (email, site visit). Never breaks the chat.
async function updateNewColumns(conversationId, row) {
    const result = await database().from("conversations").update(row).eq("id", conversationId);
    if (result.error && !setupMissing(result.error)) {
        console.error("Chat storage: could not update the conversation details:", result.error.message);
    }
}


/* ---------- 2. CUSTOMERS (name + phone) ----------
   Returns { customerId, conversationId, isNewLead }.
   isNewLead = true the FIRST time this conversation gets a customer
   (the controller then emails the team once). */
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
    const conversation = await findOrCreateConversation(lead.sessionId, lead);
    const update = {
        customer_id: customer.data.id,
        customer_name: lead.name,
        customer_phone: lead.phone
    };
    if (lead.budget) update.budget = lead.budget;
    if (lead.propertyType) update.property_type = lead.propertyType;
    if (lead.location) update.location = lead.location;

    const linked = await db.from("conversations").update(update).eq("id", conversation.id);
    if (linked.error) {
        throw failed("link the customer to the conversation", linked.error);
    }
    if (lead.email) {
        await updateNewColumns(conversation.id, { customer_email: lead.email });
    }

    let isNewLead = false;
    if (!conversation.customer_id) {
        isNewLead = true;
    }
    return { customerId: customer.data.id, conversationId: conversation.id, isNewLead: isNewLead };
}


/* ---------- 3. MESSAGES ---------- */

async function saveMessages(batch) {
    const db = database();
    const conversation = await findOrCreateConversation(batch.sessionId, batch);

    const rows = batch.messages.map(function (message) {
        return {
            conversation_id: conversation.id,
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
        conversationId: conversation.id,
        savedSeqs: rows.map(function (row) { return row.seq; })
    };
}


/* ---------- 4. CONTACT FORM INSIDE THE CHAT ----------
   contact: { sessionId, requestType ("enquiry" | "site_visit"), name, phone,
              email, property, visitDate, lastQuestion, pageUrl, userAgent }
   Saves the customer + links them to the conversation, adds one row to
   chat_contact_requests and marks a site visit on the conversation.
   Returns { conversationId, requestSaved }. */
async function saveContactRequest(contact) {
    const db = database();

    // 1. The customer and the conversation (same as the name + phone questions)
    const lead = await saveLead({
        sessionId: contact.sessionId,
        name: contact.name,
        phone: contact.phone,
        email: contact.email,
        pageUrl: contact.pageUrl,
        userAgent: contact.userAgent
    });

    // 2. A short note for the team
    let message = "Enquiry sent from the chat.";
    if (contact.requestType === "site_visit") {
        message = "Site visit request sent from the chat.";
        if (contact.visitDate) {
            message += " Preferred date: " + contact.visitDate + ".";
        }
    }
    message += " Interested in: " + (contact.property || "not specified") + ".";
    if (contact.lastQuestion) {
        message += " Last question in the chat: \"" + contact.lastQuestion + "\"";
    }

    // 3. The request itself (chat_contact_requests)
    let requestSaved = true;
    const inserted = await db.from("chat_contact_requests").insert([{
        conversation_id: lead.conversationId,
        session_id: contact.sessionId,
        request_type: contact.requestType,
        full_name: contact.name,
        phone: contact.phone,
        email: contact.email,
        property_interest: contact.property,
        visit_date: contact.visitDate || null,
        message: message
    }]);
    if (inserted.error) {
        requestSaved = false;
        if (!setupMissing(inserted.error)) {
            console.error("Chat storage: could not save the chat contact request:", inserted.error.message);
        }
    }

    // 4. Site visit: marked on the conversation, so the admin list can filter it
    if (contact.requestType === "site_visit") {
        await updateNewColumns(lead.conversationId, {
            site_visit_requested: true,
            site_visit_requested_at: new Date().toISOString()
        });
    }

    return { conversationId: lead.conversationId, requestSaved: requestSaved, message: message };
}

// Lets the automated test swap in a pretend database
function setDatabaseForTests(testDatabase) {
    supabase = testDatabase;
}

module.exports = {
    saveLead: saveLead,
    saveMessages: saveMessages,
    saveContactRequest: saveContactRequest,
    normalizePhone: normalizePhone,
    setDatabaseForTests: setDatabaseForTests
};
