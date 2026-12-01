/* =====================================================================
   SERVER (backend/server.js)

   Starts the ABI Estates backend:   cd backend   then   node server.js
   The app itself is built in app.js; settings come from config/ (backend/.env).
   ===================================================================== */
const config = require("./config");
const app = require("./app.js");
const contentStore = require("./services/content-store.service.js");

app.listen(config.port, async () => {
    console.log(`Server running at http://localhost:${config.port}`);
    console.log(`Website:     http://localhost:${config.port}/`);
    console.log(`Admin panel: http://localhost:${config.port}/admin/`);

    // Load the homes, blogs, FAQs and settings (database first, website files as a fallback)
    await contentStore.start();
    const sources = contentStore.getSources();
    console.log("Content: homes from " + sources.properties + ", blogs from " + sources.blogs +
        ", chatbot FAQs from " + sources.faqs + ", settings from " + sources.settings);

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
        console.log("Admin API key: ON (scripts may use the x-admin-key header)");
    }
});
