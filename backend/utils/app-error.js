/* =====================================================================
   APP ERROR (backend/utils/app-error.js)

   An error with an HTTP status and a message that is safe to show visitors.
   Throw it anywhere:  throw new AppError(400, "Please type a question.");
   The error handler (middleware/error-handler.js) sends it as JSON:
       { ok: false, message: "Please type a question." }
   ===================================================================== */
class AppError extends Error {
    constructor(status, message, code) {
        super(message);
        this.status = status;       // e.g. 400, 404, 503
        this.code = code || "";     // short name for the error, e.g. "ai_not_configured"
    }
}

module.exports = AppError;
