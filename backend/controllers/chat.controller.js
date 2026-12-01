/* =====================================================================
   CHAT CONTROLLER (backend/controllers/chat.controller.js)

   POST /api/chat   { messages: [ { role, content, slugs? }, ... ], customerName?, sessionId? }
   Answer: { ok, reply, properties, suggestions, showEnquiryForm, enquiryProperty, enquiryType, source }
      source: "ai" (Claude) or "smart" (answered from the website data without the AI)
   Used by the AI chat assistant (JS/chatbot.js).
   After answering, unanswered questions and the visitor's interests are saved
   (services/chatbot-insights.service.js) - without making the visitor wait.
   ===================================================================== */
const chat = require("../services/chat.service.js");
const insights = require("../services/chatbot-insights.service.js");

async function reply(req, res) {
    // customerName: the name the visitor confirmed in this conversation (may be empty)
    const answer = await chat.answer(req.body.messages, req.body.customerName);
    res.json({
        ok: true,
        reply: answer.reply,
        properties: answer.properties,
        suggestions: answer.suggestions,
        showEnquiryForm: answer.showEnquiryForm,
        enquiryProperty: answer.enquiryProperty,
        enquiryType: answer.enquiryType,
        source: answer.source
    });
    insights.recordTurn({ sessionId: req.body.sessionId, messages: req.body.messages, answer: answer }).catch(function (error) {
        console.warn("Chat insights not saved: " + error.message);
    });
}

module.exports = {
    reply: reply
};
