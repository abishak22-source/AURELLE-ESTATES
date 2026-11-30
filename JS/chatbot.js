/* =====================================================================
   ABI ESTATES - AI CHAT ASSISTANT (chatbot.js)

   The "Aurelle AI Assistant" chat button (bottom-right) on every page.
   core.js (part 13) loads this file, so it is not written in any HTML page.
      1. SETTINGS          - name, starter questions, server address
      2. SAVED CHAT        - keeps the conversation while moving between pages
      3. BUILD THE WINDOW  - the button, the chat window and the input box
      4. SHOW MESSAGES     - text, home cards, suggestion chips, enquiry form
      2b. SAVE TO DATABASE - every message is saved in Supabase (through the backend)
      4b. LEAD QUESTIONS   - full name, then mobile number (one at a time)
      4c. LOCAL ANSWERS    - answers from the website data when the AI is offline
      5. TALK TO THE AI    - sends the question to the server (POST /api/chat)
      6. ENQUIRY FORM      - sends name/phone/email to the existing /api/enquiry
      7. OPEN / MINIMISE / CLOSE

   The AI runs on the server (backend). No API key or database key is in this file:
   the browser only talks to the backend, and the backend talks to Supabase.
   The look is in CSS/premium.css (part 19), the movement in CSS/animations.css.
   ===================================================================== */
(function () {

    /* ---------- 1. SETTINGS ---------- */
    const config = window.SITE_CONFIG || {};
    const root = document.body.getAttribute("data-root") || "";    // "" on the home page, "../../" in /PAGES
    let apiBase = "http://localhost:5000";
    if (config.apiBaseUrl) {
        apiBase = config.apiBaseUrl;                                // set in site-config.js
    }
    const ASSISTANT_NAME = "ABI Property Assistant";
    // ★ The assistant's pictures (transparent background):
    //   ASSISTANT_PICTURE = welcome card (waist-up), ASSISTANT_FACE = round header avatar.
    //   To change her, replace these two files in the IMAGES folder.
    const ASSISTANT_PICTURE = root + "IMAGES/chat-assistant.webp";
    const ASSISTANT_FACE = root + "IMAGES/chat-assistant-face.webp";
    const STORAGE_KEY = "abiChat";       // where the conversation is saved in this browser tab
    const ANSWER_TIMEOUT = 95000;        // stop waiting for an answer after 95 seconds (the server gives up at 85)

    // Example questions (the chat now starts with the lead questions in LEAD_STEPS below)
    const starterQuestions = [
        "Show me your latest offers.",
        "What properties are available?",
        "Do you have 2 BHK apartments?",
        "What is the price range?",
        "Which locations do you cover?",
        "Tell me about your premium properties.",
        "What amenities are available?",
        "Can I book a site visit?",
        "How can I contact your team?"
    ];


    // ★ LEAD QUESTIONS: asked one at a time when the chat opens. After them the normal
    //   AI conversation starts. To ask more (for example the budget), add a step to
    //   LEAD_STEPS below, e.g. { key: "budget", question: "...", options: BUDGET_OPTIONS }.
    const BUDGET_OPTIONS = ["Below ₹50L", "₹50L–₹1Cr", "₹1Cr–₹2Cr", "₹2Cr–₹3Cr", "Above ₹3Cr"];
    const TYPE_OPTIONS = ["2 BHK", "3 BHK", "4 BHK", "Villa", "Plot"];
    const LOCATION_OPTIONS = ["Guindy", "OMR", "ECR", "Porur", "Sholinganallur", "Other"];
    const LEAD_STEPS = [
        { key: "name",  question: "To get started, may I know your full name?" },
        { key: "phone", question: "Nice to meet you, {name}! What is your mobile number?" }
    ];
    const TYPING_TIME = 700;   // how long the typing dots show before each question (milliseconds)


    /* ---------- 2. SAVED CHAT ----------
       sessionStorage keeps the chat while the visitor moves between pages.
       It is cleared when the browser tab is closed. */
    function loadChat() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
            if (saved && Array.isArray(saved.messages)) {
                if (!saved.lead) {
                    saved.lead = newLead();
                }
                if (typeof saved.lead.email !== "string") saved.lead.email = "";
                if (!saved.sessionId) saved.sessionId = createSessionId();
                if (!saved.nextSeq) saved.nextSeq = 1;
                return saved;
            }
        } catch (error) {
            // nothing saved (or storage blocked): start a new chat
        }
        return { messages: [], isOpen: false, lead: newLead(), sessionId: createSessionId(), nextSeq: 1 };
    }

    function createSessionId() {
        if (window.crypto && typeof window.crypto.randomUUID === "function") {
            return window.crypto.randomUUID();
        }
        return "chat-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    }

    // The visitor's answers to the lead questions. They belong to ONE conversation only:
    // a new conversation always starts with an empty lead (see newConversation).
    // fixingName = true while we wait for the visitor's correct name ("I am not Ashok").
    function newLead() {
        return { name: "", phone: "", email: "", budget: "", type: "", location: "", wantsOtherLocation: false, done: false, savedFor: "", fixingName: false };
    }

    /* ---------- 2b. SAVE TO DATABASE ----------
       Every message gets a number (seq: 1, 2, 3 ...) and is sent to the backend
       straight away: POST /api/chat/messages. The backend saves it in Supabase
       (table chat_messages). Messages wait in order; if the server cannot be
       reached they are sent again a little later, and a message that was
       already saved is never saved twice. */
    let isSending = false;
    let sendAgain = false;
    let retryTimer = null;
    let retryDelay = 2000;       // first retry after 2 seconds, then longer (up to 30 seconds)

    // Give a new message its number, time and source before it is shown
    function numberMessage(message) {
        message.seq = chat.nextSeq;
        chat.nextSeq += 1;
        message.sentAt = new Date().toISOString();
        if (message.isError) {
            message.saved = true;   // error notes are not part of the conversation
        } else {
            message.saved = false;
        }
        return message;
    }

    function unsavedMessages() {
        return chat.messages.filter(function (message) {
            return message.saved === false && message.seq && message.text;
        });
    }

    function scheduleRetry() {
        if (retryTimer !== null) {
            return;
        }
        retryTimer = window.setTimeout(function () {
            retryTimer = null;
            saveToDatabase(false);
        }, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 30000);
    }

    // Send all unsaved messages (in order). keepalive = true when the page is closing.
    function saveToDatabase(keepalive) {
        saveLeadToDatabase();
        const waiting = unsavedMessages();
        if (waiting.length === 0) {
            return;
        }
        if (isSending && !keepalive) {
            sendAgain = true;        // send the newest ones when the current request is done
            return;
        }
        isSending = true;
        const sessionId = chat.sessionId;
        const batch = waiting.slice(0, 50).map(function (message) {
            const item = { seq: message.seq, role: message.role, content: message.text, source: message.source || "", sentAt: message.sentAt };
            if (message.properties && message.properties.length) {
                item.properties = message.properties.map(function (home) { return home.slug; });
            }
            return item;
        });

        fetch(apiBase + "/api/chat/messages", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId: sessionId, pageUrl: window.location.href, messages: batch }),
            keepalive: keepalive === true
        }).then(function (response) {
            return response.json().then(function (result) {
                if (!response.ok || !result.ok) {
                    throw new Error(result.message || "save failed");
                }
                return result;
            });
        }).then(function (result) {
            // Mark the saved ones (only if the visitor is still in the same conversation)
            if (chat.sessionId === sessionId) {
                const sentSeqs = batch.map(function (item) { return item.seq; });
                chat.messages.forEach(function (message) {
                    if (sentSeqs.indexOf(message.seq) !== -1) {
                        message.saved = true;
                    }
                });
                storeInTab();
            }
            retryDelay = 2000;
        }).catch(function () {
            console.warn("Chat: could not save messages to the server yet. Trying again soon.");
            scheduleRetry();
        }).finally(function () {
            isSending = false;
            if (sendAgain || unsavedMessages().length > 0 && retryTimer === null) {
                sendAgain = false;
                saveToDatabase(false);
            }
        });
    }

    // Name + mobile number -> table customers, linked to this conversation (POST /api/chat/lead)
    let isSendingLead = false;
    function saveLeadToDatabase() {
        if (!chat.lead.name || !chat.lead.phone || chat.lead.savedFor === chat.sessionId || isSendingLead) {
            return;
        }
        isSendingLead = true;
        const sessionId = chat.sessionId;
        const sentName = chat.lead.name;   // the name in this request
        fetch(apiBase + "/api/chat/lead", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                sessionId: sessionId,
                name: chat.lead.name,
                phone: chat.lead.phone,
                email: chat.lead.email || "",
                pageUrl: window.location.href
            })
        }).then(function (response) {
            if (!response.ok) {
                throw new Error("lead save failed");
            }
            // Only mark it saved if the name was not corrected while this request was on its way
            if (chat.sessionId === sessionId && chat.lead.name === sentName) {
                chat.lead.savedFor = sessionId;
                storeInTab();
            }
        }).catch(function () {
            console.warn("Chat: could not save the customer details yet. Trying again soon.");
            scheduleRetry();
        }).finally(function () {
            isSendingLead = false;
            if (retryTimer === null && chat.lead.savedFor !== chat.sessionId) {
                saveLeadToDatabase();   // saved, but the name changed meanwhile: send the new one
            }
        });
    }

    // Keep the chat in this browser tab (sessionStorage) while moving between pages.
    // This is only a copy for the page: the permanent record is in Supabase.
    function storeInTab() {
        try {
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(chat));
        } catch (error) {
            // storage blocked: the chat still works on this page
        }
    }

    function saveChat() {
        // Show at most the last 40 messages (older ones are already in the database)
        if (chat.messages.length > 40) {
            const cut = chat.messages.length - 40;
            chat.messages = chat.messages.filter(function (message, index) {
                return index >= cut || message.saved === false;
            });
        }
        storeInTab();
        saveToDatabase(false);
    }

    const chat = loadChat();
    let isWaiting = false;


    /* ---------- 3. BUILD THE WINDOW ---------- */
    const chatbot = document.createElement("div");
    chatbot.className = "chatbot";
    chatbot.innerHTML =
        '<button class="chatbot-launcher" type="button" aria-controls="chatbot-window" aria-expanded="false" aria-label="Open the ' + ASSISTANT_NAME + ' chat">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="8.5" cy="9.6" r="1.1" fill="currentColor"/><circle cx="12" cy="9.6" r="1.1" fill="currentColor"/><circle cx="15.5" cy="9.6" r="1.1" fill="currentColor"/></svg>' +
            '<span class="chatbot-launcher-badge" aria-hidden="true">AI</span>' +
            '<span class="chatbot-unread" aria-hidden="true"></span>' +
        '</button>' +
        '<section class="chatbot-window" id="chatbot-window" role="dialog" aria-label="' + ASSISTANT_NAME + '">' +
            '<header class="chatbot-header">' +
                '<span class="chatbot-avatar"><img src="' + ASSISTANT_FACE + '" alt="" width="160" height="160"></span>' +
                '<div class="chatbot-heading">' +
                    '<p class="chatbot-title">' + ASSISTANT_NAME + '</p>' +
                    '<p class="chatbot-status"><span class="chatbot-status-dot"></span>Online &middot; ABI Estates</p>' +
                '</div>' +
                '<button class="chatbot-header-button chatbot-restart" type="button" aria-label="Restart the chat" title="Restart">' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
                '</button>' +
                '<button class="chatbot-header-button chatbot-minimise" type="button" aria-label="Minimise the chat" title="Minimise">' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
                '</button>' +
                '<button class="chatbot-header-button chatbot-close" type="button" aria-label="End the chat and clear the conversation" title="End chat">' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
                '</button>' +
            '</header>' +
            '<div class="chatbot-messages" aria-live="polite"></div>' +
            '<form class="chatbot-input" novalidate>' +
                '<label class="chatbot-hidden-text" for="chatbot-question">Your question</label>' +
                '<textarea id="chatbot-question" rows="1" maxlength="500" placeholder="Type your answer or question..."></textarea>' +
                '<button class="chatbot-send" type="submit" aria-label="Send">' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l15-7-5.5 15-2.6-6.1z" fill="currentColor"/></svg>' +
                '</button>' +
            '</form>' +
            '<p class="chatbot-disclaimer">AI answers can contain mistakes. Please confirm details with our team.</p>' +
        '</section>';
    document.body.appendChild(chatbot);

    const launcher = chatbot.querySelector(".chatbot-launcher");
    const chatWindow = chatbot.querySelector(".chatbot-window");
    const messageList = chatbot.querySelector(".chatbot-messages");
    const inputForm = chatbot.querySelector(".chatbot-input");
    const inputBox = chatbot.querySelector("#chatbot-question");
    const sendButton = chatbot.querySelector(".chatbot-send");


    /* ---------- 4. SHOW MESSAGES ---------- */

    // Make text safe to put inside HTML (stops anyone injecting code through the chat)
    function safe(text) {
        return String(text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    // Plain text -> paragraphs. Lines starting with "- " become a list. **word** becomes bold.
    function formatText(text) {
        const lines = safe(text).split("\n");
        let html = "";
        let inList = false;
        lines.forEach(function (line) {
            const trimmed = line.trim().replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
            if (trimmed.indexOf("- ") === 0) {
                if (!inList) {
                    html += "<ul>";
                    inList = true;
                }
                html += "<li>" + trimmed.slice(2) + "</li>";
            } else {
                if (inList) {
                    html += "</ul>";
                    inList = false;
                }
                if (trimmed !== "") {
                    html += "<p>" + trimmed + "</p>";
                }
            }
        });
        if (inList) {
            html += "</ul>";
        }
        return html;
    }

    // One home as a small card: photo, name, place, price, and two buttons
    function homeCardHtml(home) {
        let rooms = home.bedrooms + " BHK";
        if (home.bedrooms === 0) {
            rooms = "Plot";
        }
        let price = '<span class="chatbot-card-price">' + safe(home.price) + '</span>';
        if (home.offerPrice) {
            price = '<span class="chatbot-card-price"><s>' + safe(home.price) + '</s> ' + safe(home.offerPrice) + '</span>' +
                    '<span class="chatbot-card-offer">🔥 Flash offer</span>';
        }
        let status = home.status;
        if (home.possession) {
            status += " · " + home.possession;
        }
        return '<article class="chatbot-card">' +
            '<img src="' + root + 'IMAGES/' + safe(home.image) + '" alt="' + safe(home.imageText) + '" width="800" height="533" loading="lazy">' +
            '<div class="chatbot-card-body">' +
                '<h4>' + safe(home.name) + '</h4>' +
                '<p class="chatbot-card-meta">' + safe(home.location) + ' · ' + safe(home.typeLabel) + '</p>' +
                '<p class="chatbot-card-meta">' + safe(rooms) + ' · ' + safe(home.size) + ' · ' + safe(status) + '</p>' +
                '<p class="chatbot-card-prices">' + price + '</p>' +
                '<div class="chatbot-card-actions">' +
                    '<a href="' + root + 'PAGES/property/?slug=' + encodeURIComponent(home.slug) + '">View details</a>' +
                    '<button type="button" data-enquire="' + safe(home.name) + '">Enquire</button>' +
                '</div>' +
            '</div>' +
        '</article>';
    }

    // The enquiry form shown inside the chat (sent with part 6)
    function enquiryFormHtml(index, message) {
        if (message.formSent) {
            return "";
        }
        let error = "";
        if (message.formError) {
            error = message.formError;
        }
        // Ticked when the visitor asked to visit a home (the AI sets formType "site_visit")
        let visitChecked = "";
        let title = "Send an enquiry to our team";
        if (message.formType === "site_visit") {
            visitChecked = " checked";
            title = "Book a site visit";
        }
        const today = new Date().toISOString().slice(0, 10);
        return '<form class="chatbot-enquiry" data-index="' + index + '" novalidate>' +
            '<p class="chatbot-enquiry-title">' + title + '</p>' +
            '<label><span>Your name *</span><input name="name" type="text" autocomplete="name" required maxlength="80"></label>' +
            '<label><span>Phone number *</span><input name="phone" type="tel" autocomplete="tel" required maxlength="20" placeholder="+91 98765 43210"></label>' +
            '<label><span>Email address *</span><input name="email" type="email" autocomplete="email" required maxlength="120"></label>' +
            '<label><span>Interested property</span><input name="property" type="text" maxlength="120" value="' + safe(message.formProperty || "") + '" placeholder="e.g. The Kilpauk Edit"></label>' +
            '<label class="chatbot-enquiry-check"><input name="visit" type="checkbox"' + visitChecked + '> <span>I would like to book a site visit</span></label>' +
            '<label><span>Preferred visit date (optional)</span><input name="visitDate" type="date" min="' + today + '"></label>' +
            '<p class="chatbot-enquiry-message" role="status">' + safe(error) + '</p>' +
            '<button type="submit">Send enquiry</button>' +
        '</form>';
    }

    // Draw the whole conversation again (simple and reliable)
    function showMessages() {
        let html =
            '<div class="chatbot-welcome-card">' +
                '<div class="chatbot-welcome-text">' +
                    '<p class="chatbot-welcome-kicker">' + ASSISTANT_NAME + '</p>' +
                    '<p class="chatbot-welcome-title">Vanakkam! Let\'s find your home.</p>' +
                    '<p>Answer a few quick questions and our property consultant will help you. Ask me about our homes any time.</p>' +
                '</div>' +
                '<img class="chatbot-welcome-photo" src="' + ASSISTANT_PICTURE + '" alt="Your ABI property assistant" width="480" height="470">' +
            '</div>';

        chat.messages.forEach(function (message, index) {
            const isLast = index === chat.messages.length - 1;
            if (message.role === "user") {
                html += '<div class="chatbot-message chatbot-from-user">' + formatText(message.text) + '</div>';
                return;
            }

            let extraClass = "";
            if (message.isError) {
                extraClass = " chatbot-error";
            }
            html += '<div class="chatbot-message chatbot-from-assistant' + extraClass + '">' + formatText(message.text);
            if (message.isError && message.canRetry && isLast) {
                html += '<button type="button" class="chatbot-retry">Try again</button>';
            }
            html += '</div>';

            if (message.properties && message.properties.length > 0) {
                html += '<div class="chatbot-cards">';
                message.properties.forEach(function (home) {
                    html += homeCardHtml(home);
                });
                html += '</div>';
            }
            if (message.showForm) {
                html += enquiryFormHtml(index, message);
            }
            // Clickable answers for a lead question (budget, type, location): only under the newest question
            if (isLast && message.options && message.options.length > 0 && !isWaiting) {
                html += '<div class="chatbot-chips chatbot-options">';
                message.options.forEach(function (option) {
                    html += '<button type="button" class="chatbot-chip chatbot-option" data-question="' + safe(option) + '">' + safe(option) + '</button>';
                });
                html += '</div>';
            }
            // Suggested next questions: only under the newest answer
            if (isLast && message.suggestions && message.suggestions.length > 0 && !isWaiting) {
                html += '<div class="chatbot-chips">';
                message.suggestions.forEach(function (question) {
                    html += '<button type="button" class="chatbot-chip" data-question="' + safe(question) + '">' + safe(question) + '</button>';
                });
                html += '</div>';
            }
        });

        if (isWaiting) {
            html += '<div class="chatbot-message chatbot-from-assistant chatbot-typing" aria-label="The assistant is typing"><span></span><span></span><span></span></div>';
        }

        messageList.innerHTML = html;
        messageList.scrollTop = messageList.scrollHeight;   // jump to the newest message
    }

    function addAssistantMessage(message) {
        message.role = "assistant";
        if (!message.source) {
            message.source = "bot";
        }
        chat.messages.push(numberMessage(message));
        saveChat();
        showMessages();
        if (!chatbot.classList.contains("is-open")) {
            chatbot.classList.add("has-unread");   // gold dot on the button
        }
    }


    /* ---------- 4b. LEAD QUESTIONS ----------
       Asks name -> phone -> budget -> type -> location, one at a time.
       Answers are saved in chat.lead, so a question is never asked twice
       (also after moving to another page). */

    // The first question that has no answer yet (or null when all are answered)
    function nextLeadStep() {
        for (let i = 0; i < LEAD_STEPS.length; i++) {
            if (chat.lead[LEAD_STEPS[i].key] === "") {
                return LEAD_STEPS[i];
            }
        }
        return null;
    }

    // Show the typing dots for a moment, then the assistant's message
    function sayAfterTyping(message) {
        isWaiting = true;
        sendButton.disabled = true;
        showMessages();
        window.setTimeout(function () {
            isWaiting = false;
            sendButton.disabled = false;
            addAssistantMessage(message);
            updatePlaceholder();
        }, TYPING_TIME);
    }

    // Ask the next unanswered question, or finish when everything is answered
    function askNextQuestion() {
        const step = nextLeadStep();
        if (!step) {
            finishLead();
            return;
        }
        sayAfterTyping({
            text: step.question.replace("{name}", chat.lead.name),
            options: step.options || [],
            leadStep: step.key,
            source: "lead"
        });
    }

    // Placeholder text in the input box follows the current question
    function updatePlaceholder() {
        const step = nextLeadStep();
        let text = "Ask about homes, prices or locations...";
        if ((!chat.lead.done || chat.lead.fixingName) && step) {
            if (step.key === "name") {
                text = "Type your name...";
            } else if (step.key === "phone") {
                text = "Type your phone number...";
            } else {
                text = "Choose an option above or type...";
            }
        }
        inputBox.placeholder = text;
    }

    // Find the option that matches what the visitor typed ("villa" -> "Villa")
    function matchOption(text, options) {
        const typed = text.toLowerCase().replace(/\s+/g, "");
        for (let i = 0; i < options.length; i++) {
            if (options[i].toLowerCase().replace(/\s+/g, "") === typed) {
                return options[i];
            }
        }
        return "";
    }

    /* ---------- NAMES ----------
       Reading a name from what the visitor typed, and noticing when they
       correct it ("I am not Ashok", "my name is Ravi"). */

    // "My name is ravi kumar." -> "ravi kumar" (removes the words around the name)
    function cleanName(text) {
        let name = text.trim().replace(/^(hi|hello|hey|vanakkam)[\s,!.]+/i, "");
        name = name.replace(/^(my name is|my name's|name is|i am|i'm|im|this is|it's|it is|call me)\s+/i, "");
        name = name.split(/[,.!?;]| and | but /i)[0];   // stop at the end of the name
        return name.replace(/\s+/g, " ").trim();
    }

    // A name has 2-60 characters, at most 5 words, no numbers or @, and does not
    // start with "not" ("I am not sure" is not a name)
    function isValidName(name) {
        return name.length >= 2 && name.length <= 60 && !/[0-9@?]/.test(name) &&
               name.split(" ").length <= 5 && !/^not\b/i.test(name);
    }

    // "ravi kumar" -> "Ravi Kumar"
    function capitalise(name) {
        return name.split(" ").map(function (word) {
            return word.charAt(0).toUpperCase() + word.slice(1);
        }).join(" ");
    }

    // Makes a name safe to use inside a search pattern
    function escapePattern(text) {
        return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    // True when the visitor says the name we have is wrong:
    // "I am not Ashok", "not Ashok", "wrong name", "that's not my name"
    function deniesName(text) {
        const lower = text.toLowerCase();
        if (/(wrong name|not my name|incorrect name|that'?s not me|that is not me|wrong person)/.test(lower)) {
            return true;
        }
        if (chat.lead.name === "") {
            return false;
        }
        // "not" followed by any word of the saved name ("I'm not interested" does NOT match)
        return chat.lead.name.toLowerCase().split(" ").some(function (word) {
            if (word.length < 2) {
                return false;
            }
            return new RegExp("(^|\\s)not\\s+(mr\\.?\\s+|ms\\.?\\s+|mrs\\.?\\s+)?" + escapePattern(word) + "(?![\\p{L}])", "iu").test(lower);
        });
    }

    // The new name in "my name is Ravi" / "call me Ravi", or "" if there is none.
    // "I am Ravi" only counts right after a denial ("I am not Ashok, I am Ravi"),
    // so "I am looking for a villa" is never read as a name.
    function newNameIn(text, afterDenial) {
        const patterns = [/\bmy name is\s+(.+)/i, /\bmy name's\s+(.+)/i, /\bcall me\s+(.+)/i];
        if (afterDenial) {
            patterns.push(/\b(?:i am|i'm|im|it's|it is|this is)\s+(?!not\b)(.+)/i);
        }
        for (let i = 0; i < patterns.length; i++) {
            const found = text.match(patterns[i]);
            if (found) {
                const name = cleanName(found[1]);
                if (isValidName(name)) {
                    return capitalise(name);
                }
            }
        }
        return "";
    }

    // Save a new (corrected) name. savedFor = "" sends it to the database again.
    function setName(name) {
        chat.lead.name = name;
        chat.lead.fixingName = false;
        chat.lead.savedFor = "";
        saveChat();
    }

    // Handles a name correction. Returns true when it answered the visitor.
    function handleNameCorrection(text) {
        if (chat.lead.name === "") {
            return false;   // no name yet: the name question handles it
        }
        const denied = deniesName(text);
        const newName = newNameIn(text, denied);
        if (!denied && newName === "") {
            return false;   // not about the name
        }

        // "I am not Ashok, I am Ravi" / "my name is Ravi": update it straight away
        if (newName !== "" && newName.toLowerCase() !== chat.lead.name.toLowerCase()) {
            setName(newName);
            confirmNameChange(true);
            return true;
        }
        // "My name is Ashok" when that is already the name we have
        if (!denied) {
            sayAfterTyping({ text: "Yes, " + chat.lead.name + ", that's the name I have for you. How can I help you today?", source: "lead" });
            return true;
        }
        // "I am not Ashok": say sorry and ask for the correct name
        chat.lead.name = "";
        chat.lead.fixingName = true;
        saveChat();
        sayAfterTyping({
            text: "I'm so sorry about that! May I know your correct name, please?",
            leadStep: "name",
            source: "lead"
        });
        return true;
    }

    // After a corrected name: thank them, then carry on where the chat was
    function confirmNameChange(apologise) {
        if (!chat.lead.done) {
            askNextQuestion();   // still collecting details: the next question uses the new name
            return;
        }
        let text = "Thank you, " + chat.lead.name + "! I've updated your name. How can I help you today?";
        if (apologise) {
            text = "Sorry for the mix-up, " + chat.lead.name + "! I've updated your name. How can I help you today?";
        }
        sayAfterTyping({
            text: text,
            suggestions: ["What properties are available?", "Show me your latest offers."],
            source: "lead"
        });
    }

    // Check one answer. Returns an error text, "OTHER", or "" when the answer was saved.
    function saveAnswer(step, text) {
        if (step.key === "name") {
            const name = cleanName(text);
            if (!isValidName(name)) {
                return "Could you share your name, please? (letters only)";
            }
            chat.lead.name = capitalise(name);
            return "";
        }
        if (step.key === "phone") {
            const digits = text.replace(/[^0-9]/g, "");
            if (!/^[0-9+\-\s()]+$/.test(text) || digits.length < 10 || digits.length > 13) {
                return "That doesn't look like a phone number. Please type a 10-digit mobile number, e.g. 98765 43210.";
            }
            chat.lead.phone = text;
            return "";
        }
        if (step.key === "location" && chat.lead.wantsOtherLocation) {
            chat.lead.location = text.slice(0, 60);   // the place they typed after choosing "Other"
            chat.lead.wantsOtherLocation = false;
            return "";
        }
        const chosen = matchOption(text, step.options);
        if (chosen === "") {
            return "Please choose one of the options below.";
        }
        if (step.key === "location" && chosen === "Other") {
            chat.lead.wantsOtherLocation = true;
            return "OTHER";   // special: ask them to type the place
        }
        chat.lead[step.key] = chosen;
        return "";
    }

    // Name + mobile number given: save the customer, tell the team, then start the AI chat
    async function finishLead() {
        chat.lead.done = true;
        storeInTab();
        isWaiting = true;
        sendButton.disabled = true;
        showMessages();

        // 1. Save the customer in Supabase (table customers, linked to this conversation)
        let saved = false;
        try {
            const response = await fetch(apiBase + "/api/chat/lead", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sessionId: chat.sessionId, name: chat.lead.name, phone: chat.lead.phone, pageUrl: window.location.href })
            });
            if (response.ok) {
                saved = true;
                chat.lead.savedFor = chat.sessionId;
            }
        } catch (error) {
            saved = false;
        }

        // 2. Email the team about the new lead (the existing enquiry route). It runs in
        //    the background, so the visitor does not wait for the email.
        fetch(apiBase + "/api/enquiry", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name: chat.lead.name,
                phone: chat.lead.phone,
                interest: "Chat assistant",
                message: "New lead from the " + ASSISTANT_NAME + " chat. The full conversation is saved in Supabase (session " + chat.sessionId + ")."
            })
        }).catch(function () {});

        isWaiting = false;
        sendButton.disabled = false;
        if (saved) {
            addAssistantMessage({
                text: "Thank you, " + chat.lead.name + "! Our property consultant will contact you shortly. Meanwhile, how can I help you today?",
                suggestions: ["What properties are available?", "Show me your latest offers.", "Which locations do you cover?"],
                source: "lead"
            });
        } else {
            // Be honest when the details could not be saved (they are sent again automatically)
            addAssistantMessage({
                text: "Thank you, " + chat.lead.name + "! I couldn't reach our team just now, but I'll keep trying. You can also call " +
                      (config.phone || "us") + ". How can I help you today?",
                suggestions: ["What properties are available?", "Show me your latest offers."],
                source: "lead"
            });
            scheduleRetry();
        }
        updatePlaceholder();
    }

    // Every message the visitor sends (typed or clicked) comes here
    function handleVisitorText(rawText) {
        const text = rawText.trim().slice(0, 500);
        if (text === "" || isWaiting) {
            return;
        }
        chat.messages.push(numberMessage({ role: "user", text: text, source: "visitor" }));
        saveChat();

        // "I am not Ashok" / "my name is Ravi": fix the name first (never a generic answer)
        if (handleNameCorrection(text)) {
            return;
        }

        const step = nextLeadStep();
        // Still collecting details (or waiting for a corrected name), and this is an answer
        // (not a question ending with "?")
        if ((!chat.lead.done || chat.lead.fixingName) && step && text.slice(-1) !== "?") {
            const wasFixingName = chat.lead.fixingName && step.key === "name";
            const problem = saveAnswer(step, text);
            if (wasFixingName && problem === "") {
                setName(chat.lead.name);   // the corrected name: save it again in the database
            }
            saveChat();
            if (problem === "OTHER") {
                sayAfterTyping({ text: "No problem. Please type your preferred location.", source: "lead" });
            } else if (problem !== "") {
                sayAfterTyping({ text: problem, options: step.options || [], leadStep: step.key, source: "lead" });
            } else if (wasFixingName) {
                confirmNameChange(false);
            } else {
                askNextQuestion();
            }
            return;
        }
        // A question: the AI answers it (or the website data, when the AI is offline)
        askAssistant();
    }


    /* ---------- 4c. LOCAL ANSWERS ----------
       Used when the AI server is not available. Answers simple questions
       from the website's own data: properties-data.js and site-config.js.
       If the answer is not in the data, it says so politely. */
    function lakhs(priceText) {
        const number = parseFloat(String(priceText).replace(/[^0-9.]/g, ""));
        if (String(priceText).indexOf("Cr") !== -1) {
            return number * 100;
        }
        return number;
    }

    // Budget option -> [lowest, highest] in lakh
    function budgetRange(budget) {
        const ranges = {
            "Below ₹50L": [0, 50],
            "₹50L–₹1Cr": [50, 100],
            "₹1Cr–₹2Cr": [100, 200],
            "₹2Cr–₹3Cr": [200, 300],
            "Above ₹3Cr": [300, 100000]
        };
        return ranges[budget] || null;
    }

    // homeCardHtml adds the IMAGES folder itself, so keep only the file name
    function cardHome(home) {
        const copy = Object.assign({}, home);
        copy.image = String(home.image).split("/").pop();
        return copy;
    }

    function localAnswer(question) {
        const q = question.toLowerCase();
        const homes = window.propertyListings;

        if (/contact|call|phone|email|address|office|hours/.test(q)) {
            return { text: "You can reach our team on " + (config.phone || "our phone line") + " or " + (config.email || "by email") + ". " + (config.hours || "") };
        }
        if (/offer|deal|discount/.test(q)) {
            let text = "";
            if (config.flashOffer && config.flashOffer.show) {
                text += "- Flash offer: save " + config.flashOffer.saving + ", now " + config.flashOffer.offerPrice + "\n";
            }
            if (config.launchOffer && config.launchOffer.show) {
                text += "- " + config.launchOffer.name + ", " + config.launchOffer.place + ": " + config.launchOffer.offerPrice + "\n";
            }
            if (text === "") {
                return { text: "There are no offers listed on the website right now." };
            }
            return { text: "Our current offers:\n" + text };
        }
        if (!homes) {
            return { text: "I'm sorry, I can't look up homes on this page. Please open the Properties page, or our consultant can help you directly." };
        }

        // Filters from the question (and the visitor's saved budget)
        let list = homes.slice();
        const found = [];
        const areaNames = [];
        homes.forEach(function (home) {
            if (areaNames.indexOf(home.area) === -1) {
                areaNames.push(home.area);
            }
        });
        areaNames.forEach(function (area) {
            if (q.indexOf(area.replace("-", " ")) !== -1) {
                list = list.filter(function (home) { return home.area === area; });
                found.push(area.replace("-", " ").toUpperCase());
            }
        });
        const bhk = q.match(/(\d)\s*bhk/);
        if (bhk) {
            list = list.filter(function (home) { return home.bedrooms === Number(bhk[1]); });
            found.push(bhk[1] + " BHK");
        }
        ["villa", "plot", "apartment", "penthouse"].forEach(function (type) {
            if (q.indexOf(type) !== -1) {
                list = list.filter(function (home) { return home.type === type; });
                found.push(type);
            }
        });
        if (q.indexOf("budget") !== -1 && budgetRange(chat.lead.budget)) {
            const range = budgetRange(chat.lead.budget);
            list = list.filter(function (home) { return lakhs(home.price) >= range[0] && lakhs(home.price) <= range[1]; });
            found.push(chat.lead.budget);
        }

        if (/location|area|where/.test(q) && found.length === 0) {
            return { text: "We have homes in: " + areaNames.map(function (a) { return a.replace("-", " "); }).join(", ") + "." };
        }
        if (/price|cost|range|cheap|expensive/.test(q) && found.length === 0) {
            const sorted = homes.slice().sort(function (a, b) { return lakhs(a.price) - lakhs(b.price); });
            return { text: "Our homes range from " + sorted[0].price + " to " + sorted[sorted.length - 1].price + "." };
        }
        if (found.length === 0) {
            return { text: "I'm sorry, I don't have that information on our website. Our property consultant will be happy to help you with it." };
        }
        if (list.length === 0) {
            return { text: "I couldn't find homes for " + found.join(", ") + " on our website right now. Our consultant can tell you about upcoming options." };
        }
        let plural = "s";
        if (list.length === 1) {
            plural = "";
        }
        return {
            text: "I found " + list.length + " home" + plural + " for " + found.join(", ") + ". Here are a few:",
            properties: list.slice(0, 3).map(cardHome)
        };
    }


    /* ---------- 5. TALK TO THE AI ---------- */

    // The conversation in the shape the server expects: role, text and the homes shown
    function conversationForServer() {
        const list = [];
        chat.messages.forEach(function (message) {
            if (message.isError) {
                return;   // error notes are not part of the conversation
            }
            const item = { role: message.role, content: message.text };
            if (message.properties) {
                item.slugs = message.properties.map(function (home) {
                    return home.slug;
                });
            }
            list.push(item);
        });
        return list;
    }

    async function askAssistant() {
        isWaiting = true;
        sendButton.disabled = true;
        showMessages();

        const stopWaiting = new AbortController();
        const timer = window.setTimeout(function () {
            stopWaiting.abort();
        }, ANSWER_TIMEOUT);

        try {
            const response = await fetch(apiBase + "/api/chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                // customerName: the name confirmed in THIS conversation ("" if not known yet)
                body: JSON.stringify({ messages: conversationForServer(), customerName: chat.lead.name }),
                signal: stopWaiting.signal
            });
            let result = null;
            try {
                result = await response.json();
            } catch (error) {
                result = null;
            }

            isWaiting = false;
            if (response.ok && result && result.ok) {
                addAssistantMessage({
                    source: "ai",
                    text: result.reply,
                    properties: result.properties || [],
                    suggestions: result.suggestions || [],
                    showForm: result.showEnquiryForm === true,
                    formProperty: result.enquiryProperty || "",
                    formType: result.enquiryType || "enquiry"
                });
            } else if (response.status === 503) {
                // The AI is not switched on: answer from the website data instead
                addAssistantMessage(markLocal(localAnswer(lastVisitorText())));
            } else {
                let text = "Sorry, something went wrong. Please try again.";
                if (result && result.message) {
                    text = result.message;
                }
                addAssistantMessage({ text: text, isError: true, canRetry: response.status !== 400 });
            }
        } catch (error) {
            isWaiting = false;
            // The server could not be reached: answer from the website data instead
            if (error.name !== "AbortError") {
                console.warn("Chat: could not reach " + apiBase + "/api/chat, so the answer comes from the website data. Start the backend with: cd backend, then node server.js");
            }
            addAssistantMessage(markLocal(localAnswer(lastVisitorText())));
        } finally {
            window.clearTimeout(timer);
            isWaiting = false;
            sendButton.disabled = false;
            showMessages();
        }
    }

    function markLocal(message) {
        message.source = "local";   // answered from the website data (AI offline)
        return message;
    }

    // The visitor's newest message (used by the local answers)
    function lastVisitorText() {
        for (let i = chat.messages.length - 1; i >= 0; i--) {
            if (chat.messages[i].role === "user") {
                return chat.messages[i].text;
            }
        }
        return "";
    }

    // Typed and clicked messages both go through the lead questions first (part 4b)
    function sendQuestion(question) {
        handleVisitorText(question);
    }

    inputForm.addEventListener("submit", function (event) {
        event.preventDefault();
        sendQuestion(inputBox.value);
        inputBox.value = "";
        inputBox.style.height = "";
    });

    // Enter sends, Shift + Enter makes a new line
    inputBox.addEventListener("keydown", function (event) {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            inputForm.requestSubmit();
        }
    });

    // The box grows with the text (up to about 4 lines)
    inputBox.addEventListener("input", function () {
        inputBox.style.height = "";
        inputBox.style.height = Math.min(inputBox.scrollHeight, 110) + "px";
    });

    // Clicks inside the conversation: chips, "Try again", "Enquire" on a card
    messageList.addEventListener("click", function (event) {
        const chip = event.target.closest(".chatbot-chip");
        if (chip) {
            sendQuestion(chip.getAttribute("data-question"));
            return;
        }
        if (event.target.closest(".chatbot-retry")) {
            chat.messages.pop();   // remove the error note, then ask again
            saveChat();
            askAssistant();
            return;
        }
        const enquire = event.target.closest("[data-enquire]");
        if (enquire) {
            const homeName = enquire.getAttribute("data-enquire");
            addAssistantMessage({
                text: "Good choice! Leave your details and our team will contact you about " + homeName + " and arrange a visit if you would like one.",
                showForm: true,
                formProperty: homeName
            });
        }
    });


    /* ---------- 6. ENQUIRY FORM ----------
       Uses the same server route as the Contact page form (/api/enquiry),
       so the enquiry is saved in the same Supabase table and emailed the same way. */
    messageList.addEventListener("submit", async function (event) {
        const form = event.target.closest(".chatbot-enquiry");
        if (!form) {
            return;
        }
        event.preventDefault();

        const message = chat.messages[Number(form.getAttribute("data-index"))];
        const status = form.querySelector(".chatbot-enquiry-message");
        const button = form.querySelector("button");
        const name = form.elements.name.value.trim();
        const phone = form.elements.phone.value.trim();
        const email = form.elements.email.value.trim();
        const property = form.elements.property.value.trim();
        const wantsVisit = form.elements.visit.checked;
        const visitDate = form.elements.visitDate.value;   // "2026-12-05" or ""

        const phoneDigits = phone.replace(/[^0-9]/g, "");
        if (name === "") {
            status.textContent = "Please enter your name.";
            return;
        }
        if (phoneDigits.length < 8) {
            status.textContent = "Please enter a phone number we can call.";
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            status.textContent = "Please enter a valid email address.";
            return;
        }
        if (visitDate !== "" && visitDate < new Date().toISOString().slice(0, 10)) {
            status.textContent = "Please choose a visit date from today onwards.";
            return;
        }

        // Keep the contact details entered in this existing form with this chat session.
        chat.lead.name = name;
        chat.lead.phone = phone;
        chat.lead.email = email;
        chat.lead.type = property;
        chat.lead.savedFor = "";   // send the updated details to the database again
        saveChat();

        // Site visit requests are marked clearly at the start of the message for the team
        let requestText = "Enquiry";
        if (wantsVisit) {
            requestText = "SITE VISIT REQUEST";
            if (visitDate !== "") {
                requestText += " (preferred date: " + visitDate + ")";
            }
        }

        // The visitor's latest question gives the team some context
        let lastQuestion = "";
        chat.messages.forEach(function (item) {
            if (item.role === "user") {
                lastQuestion = item.text;
            }
        });

        status.textContent = "Sending your enquiry...";
        button.disabled = true;

        try {
            const response = await fetch(apiBase + "/api/enquiry", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: name,
                    email: email,
                    phone: phone,
                    interest: property,
                    message: requestText + " - sent from the " + ASSISTANT_NAME + " chat. Interested in: " + (property || "not specified") +
                             '. Last question in the chat: "' + (lastQuestion || "none") + '"'
                })
            });
            const result = await response.json();
            if (!response.ok || result.ok !== true) {
                throw new Error(result.message || "Enquiry failed");
            }

            message.formSent = true;
            message.formError = "";
            let thanks = "Thank you, " + name + "! Your enquiry has been sent. Our team will contact you soon";
            if (wantsVisit) {
                thanks = "Thank you, " + name + "! Your site visit request has been sent. Our team will call or email you to confirm a time";
            }
            if (result.emailSent) {
                thanks += ", and a confirmation email is on its way to " + email + ".";
            } else {
                thanks += ".";
            }
            addAssistantMessage({
                text: thanks,
                suggestions: ["What properties are available?", "Show me your latest offers."]
            });
        } catch (error) {
            message.formError = "Sorry, we could not send your enquiry. Please try again, or email " + (config.email || "us") + ".";
            saveChat();
            status.textContent = message.formError;
            button.disabled = false;
        }
    });


    /* ---------- 7. OPEN / MINIMISE / CLOSE ---------- */
    function openChat() {
        chatbot.classList.add("is-open");
        chatbot.classList.remove("has-unread");
        document.documentElement.classList.add("chatbot-is-open");   // phones: stops the page scrolling behind
        launcher.setAttribute("aria-expanded", "true");
        chat.isOpen = true;
        saveChat();
        showMessages();
        updatePlaceholder();
        // A new chat: ask the first question (the visitor's name)
        if (chat.messages.length === 0) {
            startConversation();
        }
        window.setTimeout(function () {
            inputBox.focus({ preventScroll: true });
        }, 80);
    }

    // Minimise: hide the window, keep the conversation
    function minimiseChat() {
        chatbot.classList.remove("is-open");
        document.documentElement.classList.remove("chatbot-is-open");
        launcher.setAttribute("aria-expanded", "false");
        chat.isOpen = false;
        saveChat();
        launcher.focus({ preventScroll: true });
    }

    // Start a conversation: always ask for the name. The next person to use this
    // browser may be someone else, so we never guess it from an earlier chat.
    function startConversation() {
        askNextQuestion();
    }

    // A new conversation (new session id, numbers start at 1 again, empty details).
    // The old conversation stays in the database; it is never overwritten, and
    // its name and phone number are never carried into the new one.
    function newConversation() {
        saveToDatabase(true);   // send anything still waiting for the old conversation first
        chat.messages = [];
        chat.sessionId = createSessionId();
        chat.nextSeq = 1;
        chat.lead = newLead();
    }

    // Close: end the chat and clear the conversation from the window
    function closeChat() {
        newConversation();
        minimiseChat();
        showMessages();
    }

    // Restart: a fresh conversation
    function restartChat() {
        if (isWaiting) {
            return;
        }
        newConversation();
        storeInTab();
        showMessages();
        startConversation();
    }

    launcher.addEventListener("click", function () {
        if (chatbot.classList.contains("is-open")) {
            minimiseChat();
        } else {
            openChat();
        }
    });
    chatbot.querySelector(".chatbot-restart").addEventListener("click", restartChat);
    chatbot.querySelector(".chatbot-minimise").addEventListener("click", minimiseChat);
    chatbot.querySelector(".chatbot-close").addEventListener("click", closeChat);

    // Escape minimises the chat (when the focus is inside it)
    chatWindow.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            minimiseChat();
        }
    });

    // Start: re-open the chat if it was open on the previous page.
    // Not on phones: there the chat fills the screen and would hide the new page.
    showMessages();
    // Leaving the page: send anything still waiting (keepalive lets it finish in the background)
    window.addEventListener("pagehide", function () {
        saveToDatabase(true);
    });
    // Messages that could not be saved on the previous page are sent now
    saveToDatabase(false);
    const isPhone = window.matchMedia("(max-width: 600px)").matches;
    if (chat.isOpen && isPhone) {
        chat.isOpen = false;
        saveChat();
    }
    if (chat.isOpen) {
        chatbot.classList.add("is-open", "no-animation");
        document.documentElement.classList.add("chatbot-is-open");
        launcher.setAttribute("aria-expanded", "true");
        window.setTimeout(function () {
            chatbot.classList.remove("no-animation");
        }, 50);
    }
})();
