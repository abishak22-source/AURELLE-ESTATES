/* =====================================================================
   CHAT CONTROLLER (backend/controllers/chat.controller.js)

   POST /api/chat   { messages: [ { role, content, slugs? }, ... ], customerName? }
   Answer: { ok, reply, properties, suggestions, showEnquiryForm, enquiryProperty }
   Used by the AI chat assistant (JS/chatbot.js).
   ===================================================================== */
const chat = require("../services/chat.service.js");

async function reply(req, res) {
    // customerName: the name the visitor confirmed in this conversation (may be empty)
    const answer = await chat.answer(req.body.messages, req.body.customerName);
    res.json(answer);
}

module.exports = {
    reply: reply
};
