/* =====================================================================
   CHAT STORE CONTROLLER (backend/controllers/chat-store.controller.js)

   Chatbot (public, rate limited):
      POST /api/chat/lead       save name + phone, link to the conversation
      POST /api/chat/messages   save new messages (in order)
   Admin (needs the admin key):
      GET /api/admin/conversations          newest first (?limit=&offset=&customerId=)
      GET /api/admin/conversations/:id      one conversation with every message
      GET /api/admin/customers              newest first (?limit=&offset=&search=)
      GET /api/admin/customers/:id          one customer and all their conversations
   ===================================================================== */
const store = require("../services/chat-store.service.js");
const AppError = require("../utils/app-error.js");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pageOptions(query) {
    let limit = parseInt(query.limit, 10);
    let offset = parseInt(query.offset, 10);
    if (!(limit > 0)) limit = 25;
    if (limit > 100) limit = 100;
    if (!(offset >= 0)) offset = 0;
    return { limit: limit, offset: offset };
}

function checkId(id) {
    if (!UUID.test(String(id))) {
        throw new AppError(400, "Invalid id.", "bad_id");
    }
}

async function saveLead(req, res) {
    const result = await store.saveLead(req.chatLead);
    res.json({ ok: true, conversationId: result.conversationId });
}

async function saveMessages(req, res) {
    const result = await store.saveMessages(req.chatBatch);
    res.json({ ok: true, conversationId: result.conversationId, savedSeqs: result.savedSeqs });
}

async function listConversations(req, res) {
    const options = pageOptions(req.query);
    if (req.query.customerId) {
        checkId(req.query.customerId);
        options.customerId = req.query.customerId;
    }
    const result = await store.listConversations(options);
    res.json({ ok: true, total: result.total, limit: options.limit, offset: options.offset, conversations: result.conversations });
}

async function getConversation(req, res) {
    checkId(req.params.id);
    const result = await store.getConversation(req.params.id);
    res.json({ ok: true, conversation: result.conversation, messages: result.messages });
}

async function listCustomers(req, res) {
    const options = pageOptions(req.query);
    options.search = String(req.query.search || "").slice(0, 60);
    const result = await store.listCustomers(options);
    res.json({ ok: true, total: result.total, limit: options.limit, offset: options.offset, customers: result.customers });
}

async function getCustomer(req, res) {
    checkId(req.params.id);
    const result = await store.getCustomer(req.params.id);
    res.json({ ok: true, customer: result.customer, conversations: result.conversations });
}

module.exports = {
    saveLead: saveLead,
    saveMessages: saveMessages,
    listConversations: listConversations,
    getConversation: getConversation,
    listCustomers: listCustomers,
    getCustomer: getCustomer
};
