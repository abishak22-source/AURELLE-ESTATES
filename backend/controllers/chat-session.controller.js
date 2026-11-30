/* POST /api/chat-session: save chatbot lead details and conversation. */
const chatSessions = require("../services/chat-session.service.js");

async function save(req, res) {
    await chatSessions.saveSession(req.chatSession);
    res.json({ ok: true, saved: true });
}

module.exports = { save };
