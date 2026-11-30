/* Saves one chatbot conversation and its lead details in Supabase. */
const { createClient } = require("@supabase/supabase-js");
const config = require("../config");
const AppError = require("../utils/app-error.js");

let supabase = null;
if (config.supabase.isConfigured) {
    supabase = createClient(config.supabase.url, config.supabase.serviceRoleKey);
}

async function saveSession(session) {
    if (!supabase) {
        throw new AppError(503, "Chat storage is not configured on this server.", "db_not_configured");
    }

    const row = {
        session_id: session.sessionId,
        full_name: session.lead.name,
        phone: session.lead.phone,
        email: session.lead.email,
        property_interest: session.lead.propertyInterest,
        budget: session.lead.budget,
        location: session.lead.location,
        chat_history: session.chatHistory,
        updated_at: new Date().toISOString()
    };

    const { error } = await supabase
        .from("chat_sessions")
        .upsert(row, { onConflict: "session_id" });

    if (error) {
        console.error("Supabase chat save error:", error.message);
        throw new AppError(500, "Unable to save chat session.", "chat_save_failed");
    }
    return { saved: true };
}

function setDatabaseForTests(testDatabase) {
    supabase = testDatabase;
}

module.exports = { saveSession, setDatabaseForTests };
