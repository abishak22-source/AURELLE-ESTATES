/* =====================================================================
   ADMIN AUTH (backend/middleware/admin-auth.js)

   Protects /api/admin/... (customer details and chat history).
   The request must send the admin key in a header:
       x-admin-key: <ADMIN_API_KEY from backend/.env>
   or  Authorization: Bearer <ADMIN_API_KEY>
   Without ADMIN_API_KEY in .env the admin API stays switched off.
   ===================================================================== */
const crypto = require("crypto");
const config = require("../config");
const AppError = require("../utils/app-error.js");

const failedAttempts = {};   // visitor IP -> times of recent wrong keys

function sameKey(given, expected) {
    // Compare in constant time, so the key cannot be guessed from response times
    const a = crypto.createHash("sha256").update(String(given)).digest();
    const b = crypto.createHash("sha256").update(String(expected)).digest();
    return crypto.timingSafeEqual(a, b);
}

function adminAuth(req, res, next) {
    if (!config.admin.isConfigured) {
        return next(new AppError(503, "The admin API is switched off. Set ADMIN_API_KEY in backend/.env.", "admin_off"));
    }

    // At most 10 wrong keys per visitor in 15 minutes
    const now = Date.now();
    const recent = (failedAttempts[req.ip] || []).filter(function (time) {
        return now - time < 15 * 60 * 1000;
    });
    if (recent.length >= 10) {
        return next(new AppError(429, "Too many attempts. Please try again later.", "admin_rate_limited"));
    }

    let given = req.get("x-admin-key") || "";
    const auth = req.get("authorization") || "";
    if (!given && auth.indexOf("Bearer ") === 0) {
        given = auth.slice(7);
    }
    if (!given || !sameKey(given, config.admin.apiKey)) {
        recent.push(now);
        failedAttempts[req.ip] = recent;
        return next(new AppError(401, "Admin key missing or wrong.", "admin_unauthorized"));
    }
    next();
}

module.exports = adminAuth;
