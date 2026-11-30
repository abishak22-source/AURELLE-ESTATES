/* =====================================================================
   VALIDATE CHAT (backend/middleware/validate-chat.js)

   Checks the shape of a chat request before any AI work starts:
       { messages: [ { role: "user", content: "Hello" }, ... ] }
   ===================================================================== */
const AppError = require("../utils/app-error.js");

function validateChat(req, res, next) {
    const body = req.body;
    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
        return next(new AppError(400, "Please type a question.", "empty_question"));
    }
    if (body.messages.length > 60) {
        return next(new AppError(400, "This conversation is too long. Please end the chat and start a new one.", "too_long"));
    }
    next();
}

module.exports = validateChat;
