/* =====================================================================
   CHECK THE CHAT DATABASE (backend/scripts/check-chat-database.js)

   Run it after backend/supabase/chat_database.sql:
       cd backend
       node scripts/check-chat-database.js            (read-only check)
       node scripts/check-chat-database.js --write    (also saves ONE test conversation
                                                       and reads it back)
   The test conversation is easy to find and delete in Supabase: its customer is
   called "Database Test" with phone 0000000000.
   ===================================================================== */
const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");
const config = require("../config");
const store = require("../services/chat-store.service.js");
const conversations = require("../services/admin/conversations.admin.js");   // reading chats back

async function main() {
    if (!config.supabase.isConfigured) {
        console.log("FAIL  Supabase is not configured. Set SUPABASE_URL and the secret server key in backend/.env.");
        process.exit(1);
    }
    const db = createClient(config.supabase.url, config.supabase.serviceRoleKey, { auth: { persistSession: false } });

    let allOk = true;
    for (const table of ["customers", "conversations", "chat_messages", "admin_conversation_list", "chat_contact_requests", "enquiries"]) {
        const result = await db.from(table).select("*", { count: "exact" }).limit(1);
        if (result.error) {
            allOk = false;
            console.log("FAIL  " + table + ": " + result.error.message);
        } else {
            console.log("OK    " + table + " (" + result.count + " rows)");
        }
    }
    if (!allOk) {
        console.log("\nRun backend/supabase/chat_database.sql, then separate_enquiries_chats.sql (for chat_contact_requests)," +
            " in Supabase > SQL Editor, then run this check again.");
        process.exit(1);
    }

    if (process.argv.indexOf("--write") !== -1) {
        const sessionId = "dbcheck-" + crypto.randomUUID();
        await store.saveMessages({ sessionId: sessionId, pageUrl: "", userAgent: "check script", messages: [
            { seq: 1, role: "assistant", content: "To get started, may I know your full name?", source: "lead", metadata: {}, sentAt: null },
            { seq: 2, role: "user", content: "Database Test", source: "visitor", metadata: {}, sentAt: null }
        ] });
        const lead = await store.saveLead({ sessionId: sessionId, name: "Database Test", phone: "0000000000", email: "" });
        const back = await conversations.get(lead.conversationId);
        console.log("\nOK    test conversation saved and read back: " + back.messages.length + " messages, customer \"" +
            back.conversation.customer_name + "\", message_count " + back.conversation.message_count);
    }
    console.log("\nThe chat database is ready.");
}

main().catch(function (error) {
    console.log("FAIL  " + error.message);
    process.exit(1);
});
