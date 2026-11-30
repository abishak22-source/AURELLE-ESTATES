/* =====================================================================
   LOCAL ONLY (backend/middleware/local-only.js)

   Lets a route be used only from this computer (localhost).
   Used for GET /test-email: without it, anyone who found the address
   could make the server send emails to the owner again and again.
   ===================================================================== */
const AppError = require("../utils/app-error.js");

const LOCAL_ADDRESSES = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];

function localOnly(req, res, next) {
    if (LOCAL_ADDRESSES.indexOf(req.socket.remoteAddress) === -1) {
        return next(new AppError(403, "This address can only be used on the server itself.", "local_only"));
    }
    next();
}

module.exports = localOnly;
