/* Checks and cleans chatbot lead and conversation data before saving. */
const AppError = require("../utils/app-error.js");

function cleanText(value, maxLength) {
    if (value === undefined || value === null) return "";
    return String(value).trim().slice(0, maxLength);
}

function validateChatSession(req, res, next) {
    const body = req.body || {};
    const lead = body.lead || {};
    if (typeof body.sessionId !== "string" || !/^[a-zA-Z0-9-]{8,80}$/.test(body.sessionId)) {
        return next(new AppError(400, "Invalid chat session.", "bad_session_id"));
    }
    if (!Array.isArray(body.chatHistory) || body.chatHistory.length > 40) {
        return next(new AppError(400, "Invalid chat history.", "bad_chat_history"));
    }

    const chatHistory = [];
    for (const message of body.chatHistory) {
        if (!message || (message.role !== "user" && message.role !== "assistant")) continue;
        const text = cleanText(message.text, 2000);
        if (text) chatHistory.push({ role: message.role, text });
    }

    const session = {
        sessionId: body.sessionId,
        lead: {
            name: cleanText(lead.name, 80),
            phone: cleanText(lead.phone, 25),
            email: cleanText(lead.email, 120),
            propertyInterest: cleanText(lead.propertyInterest, 120),
            budget: cleanText(lead.budget, 80),
            location: cleanText(lead.location, 80)
        },
        chatHistory
    };

    if (session.lead.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(session.lead.email)) {
        return next(new AppError(400, "Please enter a valid email address.", "bad_email"));
    }
    if (session.lead.phone && !/^[0-9+\-\s()]+$/.test(session.lead.phone)) {
        return next(new AppError(400, "Please enter a valid phone number.", "bad_phone"));
    }

    req.chatSession = session;
    next();
}

module.exports = validateChatSession;
