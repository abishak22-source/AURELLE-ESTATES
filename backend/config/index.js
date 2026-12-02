/* =====================================================================
   CONFIGURATION (backend/config/index.js)

   Reads the secret settings from backend/.env and keeps all the other
   settings in one place. Secrets (API keys, passwords) live ONLY in .env,
   which is ignored by git - never put them in this file or the website.

   backend/.env needs:
      PORT=5000
      ANTHROPIC_API_KEY=...          (AI chat assistant - from platform.claude.com)
      SUPABASE_URL=...               (enquiries database)
      SUPABASE_SECRET_KEY=... (server-only; sb_secret_...)
         (the older names SUPABASE_SERVICE_KEY or SUPABASE_SERVICE_ROLE_KEY also work)
      ADMIN_API_KEY=...              (a long random password for the admin API: /api/admin/...)
      EMAIL_USER=...  EMAIL_PASS=...  OWNER_EMAIL=...   (Gmail SMTP)
   Optional:
      ALLOWED_ORIGINS=https://your-site.com,https://www.your-site.com
         (only these websites may call the API; leave it out while developing)
   ===================================================================== */
const path = require("path");

// Load backend/.env by its full path, so it works from any folder you start the server in
require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });

function listFromText(text) {
    if (!text) {
        return [];
    }
    return text.split(",").map(function (item) {
        return item.trim();
    }).filter(function (item) {
        return item !== "";
    });
}

function isServerSupabaseKey(key) {
    if (key.indexOf("sb_secret_") === 0) {
        return true;
    }
    if (key.indexOf("eyJ") !== 0) {
        return false; // Reject publishable/anon keys for server-side database writes
    }
    try {
        const payload = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8"));
        return payload.role === "service_role";
    } catch (error) {
        return false;
    }
}

const supabaseServerKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "";

const config = {
    port: Number(process.env.PORT) || 5000,

    // Websites allowed to call this API (empty = any website, fine for local development)
    allowedOrigins: listFromText(process.env.ALLOWED_ORIGINS),

    ai: {
        apiKey: process.env.ANTHROPIC_API_KEY || "",   // read by the Anthropic SDK; never sent to the browser
        model: "claude-opus-5-5",       // the Claude model that writes the answers
        effort: "medium",               // how carefully it thinks: "low", "medium" or "high"
        maxTokens: 16000,               // longest possible answer (incl. thinking)
        requestTimeoutMs: 45000,        // give up on one AI request after 45 seconds
        maxRetries: 1,                  // retry a failed AI request once (rate limit, network)
        totalTimeoutMs: 85000,          // give up on the whole answer after 85 seconds
        maxToolRounds: 5                // most property searches the AI may run for one answer
    },

    chat: {
        assistantName: "ABI Property Assistant",
        maxHistory: 16,                 // earlier messages sent with each question
        maxQuestionLength: 600,         // longest visitor message (characters)
        maxHomesPerAnswer: 6,           // most home cards in one answer
        rateLimitPerMinute: 20          // most chat messages per visitor per minute
    },

    supabase: {
        url: process.env.SUPABASE_URL || "",
        serviceRoleKey: supabaseServerKey
    },

    // Admin API (/api/admin/...): read customers and chat history for a dashboard.
    // Off until ADMIN_API_KEY is set in backend/.env (at least 24 characters).
    admin: {
        apiKey: process.env.ADMIN_API_KEY || "",
        // Admin panel login (http://localhost:5000/admin/). People log in with their
        // Supabase Auth email + password; the backend keeps the login in two
        // httpOnly cookies that JavaScript in the browser can never read.
        sessionDays: 7,                 // stay logged in for at most 7 days without logging in again
        // Cookies are only sent over https when NODE_ENV=production (set this on the live server)
        cookieSecure: process.env.NODE_ENV === "production",
        loginAttemptsPer15Min: 10       // wrong passwords allowed per visitor every 15 minutes
    },

    // Supabase Storage bucket for uploaded images (created by backend/supabase/admin_cms.sql)
    storage: {
        bucket: "site-media",
        maxUploadBytes: 8 * 1024 * 1024,    // 8 MB per image
        maxDocumentBytes: 20 * 1024 * 1024  // 20 MB per PDF (brochures, floor plan files)
    },

    email: {
        user: process.env.EMAIL_USER || "",
        pass: process.env.EMAIL_PASS || "",
        ownerEmail: process.env.OWNER_EMAIL || ""
    }
};

config.ai.isConfigured = config.ai.apiKey !== "";
config.supabase.isConfigured = config.supabase.url !== "" && isServerSupabaseKey(config.supabase.serviceRoleKey);
config.admin.isConfigured = config.admin.apiKey.length >= 24;

module.exports = config;
