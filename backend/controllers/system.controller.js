/* =====================================================================
   SYSTEM CONTROLLER (backend/controllers/system.controller.js)

   GET /             - "the server is running" text
   GET /api/health   - which parts are set up (no secrets are shown)
   GET /test-email   - sends a test email to the owner
   ===================================================================== */
const config = require("../config");
const ai = require("../services/ai.service.js");
const email = require("../services/email.service.js");

function home(req, res) {
    res.send("Abi Backend Server is Running!");
}

function health(req, res) {
    res.json({
        ok: true,
        aiAssistant: ai.isConfigured(),               // false = ANTHROPIC_API_KEY missing
        aiModel: config.ai.model,
        enquiryDatabase: config.supabase.isConfigured,
        chatStorage: config.supabase.isConfigured,     // chat messages saved in Supabase
        adminApi: config.admin.isConfigured,           // /api/admin/... switched on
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
