/* =====================================================================
   SERVER (backend/server.js)

   Starts the ABI Estates backend:   cd backend   then   node server.js
   The app itself is built in app.js; settings come from config/ (backend/.env).
   ===================================================================== */
const config = require("./config");
const app = require("./app.js");

app.listen(config.port, () => {
    console.log(`Server running at http://localhost:${config.port}`);

    // Show at a glance what is set up (never prints the secret values)
    if (config.ai.isConfigured) {
        console.log("AI assistant: ON (" + config.ai.model + ")");
    } else {
        console.log("AI assistant: OFF - add ANTHROPIC_API_KEY=... to backend/.env and restart");
    }
    if (config.allowedOrigins.length === 0) {
        console.log("CORS: any website may call this API (fine locally; set ALLOWED_ORIGINS in backend/.env before going live)");
    } else {
        console.log("CORS: only " + config.allowedOrigins.join(", "));
    }
    if (config.supabase.isConfigured) {
        console.log("Enquiry database: ON (Supabase)");
    } else {
        console.log("Enquiry database: OFF - add SUPABASE_URL and a server-only SUPABASE_SECRET_KEY to backend/.env");
    }
    if (config.supabase.isConfigured) {
        console.log("Chat storage: ON (customers, conversations, chat_messages)");
    }
    if (config.admin.isConfigured) {
        console.log("Admin API: ON (/api/admin/... with the x-admin-key header)");
    } else {
        console.log("Admin API: OFF - add ADMIN_API_KEY=... (24+ characters) to backend/.env");
    }
});
