/* =====================================================================
   CHAT STORE CONTROLLER (backend/controllers/chat-store.controller.js)

   Chatbot (public, rate limited). Chat data never goes to "enquiries".
      POST /api/chat/lead       save name + phone, link to the conversation
                                (the first time: email the team)
      POST /api/chat/messages   save new messages (in order)
      POST /api/chat/contact    the contact / site visit form inside the chat:
                                saved with the conversation, then emailed
   Reading chats back (admin panel): controllers/admin.controller.js
   part 7 and services/admin/conversations.admin.js.
   ===================================================================== */
const store = require("../services/chat-store.service.js");
const email = require("../services/email.service.js");

/* ---------- SEND EACH EMAIL ONLY ONCE ----------
   The chatbot may send the same lead / form twice (a retry, a double click).
   We remember what was emailed for 10 minutes and do not email it again. */
const REMEMBER_FOR = 10 * 60 * 1000;   // 10 minutes in milliseconds
const alreadyEmailed = {};             // "key" -> time it was emailed

// true when this key was emailed in the last 10 minutes
function emailedRecently(key) {
    const now = Date.now();
    Object.keys(alreadyEmailed).forEach(function (oldKey) {
        if (now - alreadyEmailed[oldKey] > REMEMBER_FOR) {
            delete alreadyEmailed[oldKey];
        }
    });
    if (alreadyEmailed[key]) {
        return true;
    }
    return false;
}

// Remember a key AFTER it was saved (so a failed save can be sent again)
function rememberEmailed(key) {
    alreadyEmailed[key] = Date.now();
}

async function saveLead(req, res) {
    const lead = req.chatLead;
    const result = await store.saveLead(lead);
    res.json({ ok: true, conversationId: result.conversationId });

    // A new lead: tell the team by email (after the answer, so the visitor never waits)
    const key = "lead|" + lead.sessionId;
    if (result.isNewLead && !emailedRecently(key)) {
        rememberEmailed(key);
        email.sendChatLeadEmails({
            kind: "lead",
            name: lead.name,
            phone: lead.phone,
            email: "",   // no confirmation email for the quick name + phone questions
            message: "The visitor answered the chatbot's name and phone questions."
        }).catch(function (error) {
            console.error("Chat lead email error:", error.message);
        });
    }
}

async function saveMessages(req, res) {
    const result = await store.saveMessages(req.chatBatch);
    res.json({ ok: true, conversationId: result.conversationId, savedSeqs: result.savedSeqs });
}

async function saveContact(req, res) {
    const contact = req.chatContact;
    const key = ["contact", contact.sessionId, contact.requestType, contact.property, contact.visitDate].join("|").toLowerCase();
    if (emailedRecently(key)) {
        // Sent twice: the first one was saved and emailed, nothing new is stored
        return res.json({ ok: true, duplicate: true, emailSent: true, message: "We already have this request." });
    }

    const result = await store.saveContactRequest(contact);
    rememberEmailed(key);

    let emailSent = true;
    try {
        await email.sendChatLeadEmails({
            kind: contact.requestType,
            name: contact.name,
            phone: contact.phone,
            email: contact.email,
            property: contact.property,
            visitDate: contact.visitDate,
            message: result.message
        });
    } catch (error) {
        console.error("Chat contact email error:", error.message);
        emailSent = false;
    }
    res.json({ ok: true, emailSent: emailSent, conversationId: result.conversationId, message: "Request saved." });
}

module.exports = {
    saveLead: saveLead,
    saveMessages: saveMessages,
    saveContact: saveContact
};
