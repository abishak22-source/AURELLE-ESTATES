/* =====================================================================
   APP (backend/app.js)

   Builds the Express app in this order:
      1. security + settings  2. CORS  3. JSON body  4. API limit
      5. routes  6. website + admin panel files  7. 404 + errors
   server.js starts it. Folder guide:
      config/       settings from backend/.env
      routes/       which address goes to which controller
      controllers/  read the request, call a service, send the response
      services/     the real work (homes, blogs, AI, enquiries, email, admin)
      middleware/   steps between request and controller (limits, login, errors)

   The backend also serves the website (http://localhost:5000/) and the
   admin panel (http://localhost:5000/admin/), so the admin login cookie
   and the API are on the same address. Only the website folders are
   served - never backend/ (it holds the secret .env file).
   ===================================================================== */
const path = require("path");
const express = require("express");
const cors = require("cors");
const config = require("./config");
const routes = require("./routes");
const rateLimit = require("./middleware/rate-limit.js");
const { notFound, errorHandler } = require("./middleware/error-handler.js");

const app = express();
const SITE_ROOT = path.join(__dirname, "..");

// 1. Do not tell visitors which server software is used; basic safety headers everywhere
app.disable("x-powered-by");
app.use(function (req, res, next) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});

// 2. CORS: which websites may call this API.
//    No ALLOWED_ORIGINS in .env = any website (fine while developing locally).
//    The admin API never needs CORS: the admin panel is served from this same server.
if (config.allowedOrigins.length > 0) {
    app.use(cors({ origin: config.allowedOrigins }));
} else {
    app.use(cors());
}

// 3. Read JSON request bodies. The admin panel may send longer texts (blogs), so 2 MB there;
//    everything else stays small (chat and enquiries are short).
app.use("/api/admin", express.json({ limit: "2mb" }));
app.use(express.json({ limit: "100kb" }));

// 4. A gentle limit for the whole API: at most 120 requests per visitor per minute
//    (chat, enquiries and the admin panel have their own limits in their route files)
app.use("/api", function (req, res, next) {
    if (req.path.indexOf("/admin/") === 0) {
        return next();   // the admin panel has its own (higher) limit
    }
    return generalLimit(req, res, next);
});
const generalLimit = rateLimit(120);

// 5. All API routes
app.use(routes);

// 6a. The admin panel (ADMIN folder) with strict safety headers:
//     no framing by other sites, and only scripts/styles from this server.
let supabaseOrigin = "";
try {
    supabaseOrigin = config.supabase.url ? new URL(config.supabase.url).origin : "";
} catch (error) {
    supabaseOrigin = "";
}
app.use("/admin", function (req, res, next) {
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data: blob: " + supabaseOrigin,
        "connect-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'"
    ].join("; "));
    next();
}, express.static(path.join(SITE_ROOT, "ADMIN"), { dotfiles: "ignore" }));

// 6b. The website itself (the same files Live Server shows)
["CSS", "JS", "IMAGES", "PAGES"].forEach(function (folder) {
    app.use("/" + folder, express.static(path.join(SITE_ROOT, folder), { dotfiles: "ignore" }));
});
app.get("/index.html", function (req, res) {
    res.sendFile(path.join(SITE_ROOT, "index.html"));
});

// 7. Unknown addresses, then the error handler (always last)
app.use(notFound);
app.use(errorHandler);

module.exports = app;
