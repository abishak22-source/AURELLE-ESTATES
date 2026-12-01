/* =====================================================================
   SYSTEM CONTROLLER (backend/controllers/system.controller.js)

   GET /             - the website home page (index.html)
   GET /api/health   - which parts are set up (no secrets are shown)
   GET /test-email   - sends a test email to the owner
   ===================================================================== */
const path = require("path");
const config = require("../config");
const contentStore = require("../services/content-store.service.js");
const ai = require("../services/ai.service.js");
const email = require("../services/email.service.js");

// The website home page (the backend also serves the website: http://localhost:5000/)
function home(req, res) {
    res.sendFile(path.join(__dirname, "..", "..", "index.html"));
}

function health(req, res) {
    res.json({
        ok: true,
        aiAssistant: ai.isConfigured(),               // false = ANTHROPIC_API_KEY missing
        aiModel: config.ai.model,
        enquiryDatabase: config.supabase.isConfigured,
        chatStorage: config.supabase.isConfigured,     // chat messages saved in Supabase
        adminApi: config.admin.isConfigured,           // the ADMIN_API_KEY header for scripts
        content: contentStore.getSources(),            // where homes, blogs, FAQs... come from: "database" or "file"
        email: config.email.user !== "" && config.email.pass !== ""
    });
}

async function testEmail(req, res) {
    try {
        await email.sendTestEmail();
        res.send("Test email sent successfully!");
    } catch (error) {
        console.error("Email Error:", error.message);
        res.status(500).send("Email sending failed.");
    }
}

module.exports = {
    home: home,
    health: health,
    testEmail: testEmail
};
