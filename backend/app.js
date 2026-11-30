/* =====================================================================
   APP (backend/app.js)

   Builds the Express app in this order:
      1. security + settings  2. CORS  3. JSON body  4. API limit  5. routes  6. 404 + errors
   server.js starts it. Folder guide:
      config/       settings from backend/.env
      routes/       which address goes to which controller
      controllers/  read the request, call a service, send the response
      services/     the real work (homes, AI, enquiries, email)
      middleware/   steps between request and controller (limits, checks, errors)
   ===================================================================== */
const express = require("express");
const cors = require("cors");
const config = require("./config");
const routes = require("./routes");
const rateLimit = require("./middleware/rate-limit.js");
const { notFound, errorHandler } = require("./middleware/error-handler.js");

const app = express();

// 1. Do not tell visitors which server software is used
app.disable("x-powered-by");

// 2. CORS: which websites may call this API.
//    No ALLOWED_ORIGINS in .env = any website (fine while developing locally).
if (config.allowedOrigins.length > 0) {
    app.use(cors({ origin: config.allowedOrigins }));
} else {
    app.use(cors());
}

// 3. Read JSON request bodies (small limit: chat and enquiries are short)
app.use(express.json({ limit: "100kb" }));

// 4. A gentle limit for the whole API: at most 120 requests per visitor per minute
//    (chat and enquiries have their own, stricter limits in their route files)
app.use("/api", rateLimit(120));

// 5. All routes
app.use(routes);

// 6. Unknown addresses, then the error handler (always last)
app.use(notFound);
app.use(errorHandler);

module.exports = app;
