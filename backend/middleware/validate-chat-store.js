/* =====================================================================
   VALIDATE CHAT STORE (backend/middleware/validate-chat-store.js)

   Checks and cleans what the chatbot sends before it is saved:
      validateLead            POST /api/chat/lead       { sessionId, name, phone, ... }
      validateMessages        POST /api/chat/messages   { sessionId, messages: [...] }
      validateContactRequest  POST /api/chat/contact    the contact / site visit form
                                                        INSIDE the chatbot
   The cleaned values are put on req.chatLead / req.chatBatch / req.chatContact.
   ===================================================================== */
const AppError = require("../utils/app-error.js");

const MAX_MESSAGES_PER_REQUEST = 50;
const MAX_MESSAGE_LENGTH = 8000;

function cleanText(value, maxLength) {
    if (value === undefined || value === null) {
        return "";
    }
    return String(value).replace(/\u0000/g, "").trim().slice(0, maxLength);
}

function checkSessionId(sessionId) {
    if (typeof sessionId !== "string" || !/^[a-zA-Z0-9-]{8,80}$/.test(sessionId)) {
        return new AppError(400, "Invalid chat session.", "bad_session_id");
    }
    return null;
}

// Where the chat happened (only kept if it looks like a normal web address)
function cleanPage(body, req) {
    let pageUrl = cleanText(body.pageUrl, 300);
    if (pageUrl && !/^https?:\/\//.test(pageUrl)) {
        pageUrl = "";
    }
    return {
        pageUrl: pageUrl,
        userAgent: cleanText(req.get("user-agent"), 300)
    };
}

function validateLead(req, res, next) {
    const body = req.body || {};
    const problem = checkSessionId(body.sessionId);
    if (problem) {
        return next(problem);
    }
    const name = cleanText(body.name, 80);
    const phone = cleanText(body.phone, 25);
    const digits = phone.replace(/[^0-9]/g, "");

    if (name.length < 2) {
        return next(new AppError(400, "Please enter your full name.", "bad_name"));
    }
    if (!/^[0-9+\-\s()]+$/.test(phone) || digits.length < 10 || digits.length > 13) {
        return next(new AppError(400, "Please enter a valid mobile number.", "bad_phone"));
    }

    const email = cleanText(body.email, 120);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return next(new AppError(400, "Please enter a valid email address.", "bad_email"));
    }

    const page = cleanPage(body, req);
    req.chatLead = {
        sessionId: body.sessionId,
        name: name,
        phone: phone,
        email: email,
        budget: cleanText(body.budget, 80),
        propertyType: cleanText(body.propertyType, 80),
        location: cleanText(body.location, 80),
        pageUrl: page.pageUrl,
        userAgent: page.userAgent
    };
    next();
}

function validateMessages(req, res, next) {
    const body = req.body || {};
    const problem = checkSessionId(body.sessionId);
    if (problem) {
        return next(problem);
    }
    if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > MAX_MESSAGES_PER_REQUEST) {
        return next(new AppError(400, "Invalid chat messages.", "bad_messages"));
    }

    const messages = [];
    const seen = {};
    for (const item of body.messages) {
        if (!item || (item.role !== "user" && item.role !== "assistant")) {
            return next(new AppError(400, "Invalid message role.", "bad_role"));
        }
        const seq = Number(item.seq);
        if (!Number.isInteger(seq) || seq < 1 || seq > 100000 || seen[seq]) {
            return next(new AppError(400, "Invalid message number.", "bad_seq"));
        }
        seen[seq] = true;
        const content = cleanText(item.content, MAX_MESSAGE_LENGTH);
        if (content === "") {
            continue;   // nothing to save
        }

        // Homes shown with an answer (slugs only)
        const metadata = {};
        if (Array.isArray(item.properties)) {
            metadata.properties = item.properties.slice(0, 10).map(function (slug) {
                return cleanText(slug, 120);
            }).filter(Boolean);
        }

        let sentAt = null;
        const time = new Date(item.sentAt);
        if (item.sentAt && !isNaN(time.getTime())) {
            sentAt = time.toISOString();
        }

        messages.push({
            seq: seq,
            role: item.role,
            content: content,
            source: cleanText(item.source, 20),
            metadata: metadata,
            sentAt: sentAt
        });
    }
    if (messages.length === 0) {
        return next(new AppError(400, "There is nothing to save.", "empty_messages"));
    }
    messages.sort(function (a, b) { return a.seq - b.seq; });

    const page = cleanPage(body, req);
    req.chatBatch = {
        sessionId: body.sessionId,
        messages: messages,
        pageUrl: page.pageUrl,
        userAgent: page.userAgent
    };
    next();
}

/* The contact form inside the chatbot (name, phone, email, home, site visit).
   It is saved with the chat (table chat_contact_requests), never in "enquiries". */
function validateContactRequest(req, res, next) {
    const body = req.body || {};
    const problem = checkSessionId(body.sessionId);
    if (problem) {
        return next(problem);
    }
    const name = cleanText(body.name, 80);
    const phone = cleanText(body.phone, 25);
    const email = cleanText(body.email, 120);
    const digits = phone.replace(/[^0-9]/g, "");

    if (name.length < 2) {
        return next(new AppError(400, "Please enter your name.", "bad_name"));
    }
    if (!/^[0-9+\-\s()]+$/.test(phone) || digits.length < 8 || digits.length > 15) {
        return next(new AppError(400, "Please enter a phone number we can call.", "bad_phone"));
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return next(new AppError(400, "Please enter a valid email address.", "bad_email"));
    }

    // "site_visit" when the visitor ticked "I would like to visit", otherwise "enquiry"
    let requestType = "enquiry";
    if (body.requestType === "site_visit") {
        requestType = "site_visit";
    }

    // Preferred visit date: "2026-12-05" or nothing
    let visitDate = "";
    const dateText = cleanText(body.visitDate, 10);
    if (dateText !== "") {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText) || isNaN(new Date(dateText + "T00:00:00Z").getTime())) {
            return next(new AppError(400, "Please choose a valid visit date.", "bad_date"));
        }
        visitDate = dateText;
    }

    const page = cleanPage(body, req);
    req.chatContact = {
        sessionId: body.sessionId,
        requestType: requestType,
        name: name,
        phone: phone,
        email: email,
        property: cleanText(body.property, 120),
        visitDate: visitDate,
        lastQuestion: cleanText(body.lastQuestion, 500),
        pageUrl: page.pageUrl,
        userAgent: page.userAgent
    };
    next();
}

module.exports = {
    validateLead: validateLead,
    validateMessages: validateMessages,
    validateContactRequest: validateContactRequest
};
