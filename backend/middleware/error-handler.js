/* =====================================================================
   ERROR HANDLING (backend/middleware/error-handler.js)

   notFound     - any unknown address -> 404
   errorHandler - every error in the app ends up here and is sent as
                  { ok: false, message: "..." } with the right status.
                  The full error is written to the server console only;
                  visitors never see technical details.
   ===================================================================== */
const AppError = require("../utils/app-error.js");
const { Anthropic } = require("../services/ai.service.js");

function notFound(req, res, next) {
    next(new AppError(404, "Not found.", "not_found"));
}

// Errors from the AI provider -> a status and a friendly message (most specific first)
function aiError(error) {
    if (error instanceof Anthropic.APIUserAbortError) {
        return new AppError(504, "Sorry, that took too long. Please try again.", "ai_timeout");
    }
    if (error instanceof Anthropic.APIConnectionTimeoutError) {
        return new AppError(504, "Sorry, the assistant took too long to answer. Please try again.", "ai_timeout");
    }
    if (error instanceof Anthropic.APIConnectionError) {
        return new AppError(502, "The assistant could not connect to the AI service. Please try again.", "ai_connection");
    }
    if (error instanceof Anthropic.AuthenticationError) {
        console.error("AI: the ANTHROPIC_API_KEY in backend/.env was rejected. Check the key at platform.claude.com.");
        return new AppError(500, "The AI assistant is not set up correctly. Please contact us directly.", "ai_auth");
    }
    if (error instanceof Anthropic.PermissionDeniedError) {
        console.error("AI: this API key is not allowed to use the model. Check your Anthropic account and billing.");
        return new AppError(500, "The AI assistant is not set up correctly. Please contact us directly.", "ai_permission");
    }
    if (error instanceof Anthropic.RateLimitError) {
        return new AppError(429, "The assistant is very busy right now. Please try again in a moment.", "ai_rate_limited");
    }
    if (error instanceof Anthropic.BadRequestError) {
        console.error("AI: the request was rejected:", error.message);
        return new AppError(502, "The assistant ran into a problem. Please try again.", "ai_bad_request");
    }
    if (error instanceof Anthropic.APIError) {
        return new AppError(502, "The AI service is having a problem. Please try again in a moment.", "ai_error");
    }
    return null;
}

function errorHandler(error, req, res, next) {
    let appError = null;
    if (error instanceof AppError) {
        appError = error;
    } else if (error.type === "entity.parse.failed") {
        appError = new AppError(400, "The request was not valid JSON.", "bad_json");
    } else if (error.type === "entity.too.large") {
        appError = new AppError(413, "The request is too large.", "too_large");
    } else {
        appError = aiError(error);
    }

    if (!appError) {
        console.error("Server Error:", error.message);
        appError = new AppError(500, "Something went wrong.", "server_error");
    } else if (appError.status >= 500 && !(error instanceof AppError)) {
        console.error("Error on " + req.method + " " + req.path + ":", error.message);
    }

    res.status(appError.status).json({ ok: false, message: appError.message, code: appError.code });
}

module.exports = {
    notFound: notFound,
    errorHandler: errorHandler
};
