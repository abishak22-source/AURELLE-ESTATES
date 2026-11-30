/* =====================================================================
   RATE LIMIT (backend/middleware/rate-limit.js)

   Stops one visitor from sending too many requests in a minute
   (protects your AI bill). Usage in a route file:
       router.post("/api/chat", rateLimit(20), ...)
   ===================================================================== */
const AppError = require("../utils/app-error.js");

function rateLimit(maxPerMinute) {
    const visits = {};   // visitor IP -> times of their recent requests

    return function (req, res, next) {
        const now = Date.now();
        const recent = (visits[req.ip] || []).filter(function (time) {
            return now - time < 60000;
        });
        recent.push(now);
        visits[req.ip] = recent;

        if (recent.length > maxPerMinute) {
            return next(new AppError(429, "You are sending messages very quickly. Please wait a minute and try again.", "rate_limited"));
        }
        next();
    };
}

module.exports = rateLimit;
