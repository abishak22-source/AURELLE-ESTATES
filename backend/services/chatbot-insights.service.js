/* =====================================================================
   CHATBOT INSIGHTS (backend/services/chatbot-insights.service.js)

   After every chatbot answer (POST /api/chat) this saves, for the team:
      1. UNANSWERED QUESTIONS - questions the assistant could not answer from
         the website data -> table chatbot_unanswered (admin panel:
         Chatbot > Unanswered questions)
      2. WHAT THE VISITOR WANTS - area, home type, budget, the homes they
         asked about and site visit requests -> their row in "conversations"
   The messages themselves are saved separately by the chat window
   (POST /api/chat/messages, chat-store.service.js) - nothing changes there.

   This never slows down or breaks the chat: it runs after the answer is
   sent, and problems are only printed in the server window.
   Needs backend/supabase/chatbot_upgrade.sql (until then it is skipped).
   ===================================================================== */
const { database, isMissingTable } = require("../utils/supabase.js");

const SESSION_PATTERN = /^[a-zA-Z0-9-]{8,80}$/;   // same rule as the chat storage (validate-chat-store.js)
let warned = false;

function warnOnce(error) {
    if (warned) {
        return;
    }
    warned = true;
    if (isMissingTable(error) || /column/i.test(String(error.message))) {
        console.warn("Chat insights: run backend/supabase/chatbot_upgrade.sql in Supabase to save unanswered questions and visitor interests.");
    } else {
        console.warn("Chat insights not saved: " + error.message);
    }
}

// The visitor's latest message
function lastQuestion(messages) {
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i] && messages[i].role === "user") {
            return String(messages[i].content || "").slice(0, 2000);
        }
    }
    return "";
}

/* turn = { sessionId, messages, answer } (answer = what POST /api/chat sent back) */
async function recordTurn(turn) {
    const db = database();
    const answer = turn.answer || {};
    if (!db) {
        return;
    }
    let sessionId = "";
    if (SESSION_PATTERN.test(String(turn.sessionId || ""))) {
        sessionId = turn.sessionId;
    }

    // Which conversation is this? (the chat window creates it when the first message is saved)
    let conversation = null;
    if (sessionId) {
        const found = await db.from("conversations").select("id, interested_properties, site_visit_requested, budget, property_type, location")
            .eq("session_id", sessionId).maybeSingle();
        if (found.error) {
            warnOnce(found.error);
        } else {
            conversation = found.data;
        }
    }

    // 1. An unanswered question
    if (answer.unanswered) {
        const saved = await db.from("chatbot_unanswered").insert([{
            question: lastQuestion(turn.messages) || "(empty)",
            reply: String(answer.reply || "").slice(0, 2000),
            reason: answer.unanswered,
            session_id: sessionId,
            conversation_id: conversation ? conversation.id : null,
            property_slug: (answer.interestSlugs && answer.interestSlugs[0]) || ""
        }]);
        if (saved.error) {
            warnOnce(saved.error);
        }
    }

    // 2. What the visitor wants (only details that are known; never overwrite with empty values)
    if (conversation) {
        const update = {};
        const details = answer.details || {};
        if (details.location && details.location !== conversation.location) update.location = details.location.slice(0, 80);
        if (details.propertyType && details.propertyType !== conversation.property_type) update.property_type = details.propertyType.slice(0, 80);
        if (details.budget && details.budget !== conversation.budget) update.budget = details.budget.slice(0, 80);

        const interested = (conversation.interested_properties || []).slice();
        (answer.interestSlugs || []).forEach(function (slug) {
            if (interested.indexOf(slug) === -1 && interested.length < 20) {
                interested.push(slug);
            }
        });
        if (interested.length !== (conversation.interested_properties || []).length) {
            update.interested_properties = interested;
        }
        if (answer.siteVisitRequested && !conversation.site_visit_requested) {
            update.site_visit_requested = true;
            update.site_visit_requested_at = new Date().toISOString();
        }
        if (Object.keys(update).length > 0) {
            const result = await db.from("conversations").update(update).eq("id", conversation.id);
            if (result.error) {
                warnOnce(result.error);
            }
        }
    }
}

module.exports = {
    recordTurn: recordTurn
};
