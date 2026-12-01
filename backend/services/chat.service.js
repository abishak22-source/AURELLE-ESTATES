/* =====================================================================
   CHAT SERVICE (backend/services/chat.service.js)

   Answers one visitor question for POST /api/chat:
      1. INSTRUCTIONS - who the assistant is and how it must answer
      2. TOOLS        - property search the AI can run on the real data
      3. CONVERSATION - cleans the messages the browser sent
      4. ANSWER       - asks Claude (with tools) and returns
                        { ok, reply, properties, suggestions, showEnquiryForm, enquiryProperty }
   The AI is told to use ONLY this information and never to invent
   homes, prices, offers or availability.
   ===================================================================== */
const config = require("../config");
const AppError = require("../utils/app-error.js");
const ai = require("./ai.service.js");
const knowledge = require("./knowledge.service.js");
const properties = require("./property.service.js");
const contentStore = require("./content-store.service.js");
const smartAnswers = require("./smart-answer.service.js");


/* ---------- 1. INSTRUCTIONS ---------- */

// Totals for general questions ("which areas?", "what is the price range?")
function overviewText() {
    const numbers = properties.overview();
    const lines = ["Total homes: " + numbers.total + " (all in Chennai)."];
    lines.push("Areas (area code: number of homes, example places):");
    Object.keys(numbers.areas).forEach(function (area) {
        const info = numbers.areas[area];
        lines.push("- " + area + ": " + info.count + " homes, e.g. " + info.places.slice(0, 4).join("; "));
    });
    lines.push("Property types: " + Object.keys(numbers.typeCounts).map(function (type) {
        return type + " (" + numbers.typeCounts[type] + ")";
    }).join(", "));
    lines.push("Bedrooms: " + Object.keys(numbers.bedroomCounts).map(function (rooms) {
        return rooms + " (" + numbers.bedroomCounts[rooms] + ")";
    }).join(", "));
    lines.push("Price range: from " + numbers.cheapest.price + " (" + numbers.cheapest.name + ") to " + numbers.dearest.price + " (" + numbers.dearest.name + ").");
    lines.push("Availability values: " + properties.STATUSES.join(", ") + ".");
    return lines.join("\n");
}

function offerHome() {
    const offer = knowledge.getActiveOffer();
    if (!offer) {
        return null;
    }
    return properties.findBySlug(offer.propertySlug);
}

function buildInstructions() {
    const name = config.chat.assistantName;
    const home = offerHome();
    let offer = knowledge.offerText("", "");
    if (home) {
        offer = knowledge.offerText(home.name, home.price);
    }
    const lines = [
        "You are " + name + ", the website assistant for ABI Estates, a real estate company in Chennai, India. " +
        "You talk with visitors like a friendly, professional property consultant: answer their questions, recommend suitable homes, compare homes, and help them book a site visit or send an enquiry.",
        "Visitors may call the company \"Aurelle Estates\" (the name of this assistant): treat Aurelle Estates and ABI Estates as the same company.",
        "",
        "How to answer:",
        "- Use only the information below and the results of your tools. Never invent homes, prices, discounts, availability, amenities or company details. " +
        "If the answer is not available, say plainly that you don't have that information, and offer to pass the question to the team.",
        "- To find homes, always use the search_properties tool - never list homes from memory. Turn budgets into lakh (1 crore = 100 lakh; \"under 2 crore\" means max_price_lakh 200). " +
        "Map place names to an area code using the overview (for example \"near OMR\" is area omr). If a search finds nothing, try a wider search once, and say clearly that nothing matched exactly.",
        "- For questions about specific homes, and to compare homes, use get_property_details with their slugs. It returns highlights (amenities), specifications added by the team " +
        "(for example floor, facing, car parking) and nearby_landmarks (well-known places in the area - names only, never say how far they are). " +
        "If a detail such as parking, floor or a payment plan is not in that data, say our property consultant will confirm it, and set could_not_answer to true.",
        "- could_not_answer: true only when you could not answer the visitor's question from the information you have (the team reviews these questions); otherwise false.",
        "- Visitors may write in Tamil or Tanglish (Tamil in English letters): understand it and answer in simple English, or in Tanglish if they clearly prefer it.",
        "- Put the slugs of the homes you recommend in property_slugs (best match first, at most " + config.chat.maxHomesPerAnswer + "), only slugs your tools returned. " +
        "The website shows each one as a card with photo, price, size and links, so in reply give a short overview instead of repeating every detail. Mention how many homes matched in total when that helps.",
        "- Questions like \"what about the cheaper one?\" refer to the conversation so far. Earlier answers end with a [Homes shown: ...] note listing the homes you recommended.",
        "- If a question is too unclear to answer well, ask one short question back (for example their budget, preferred area or number of bedrooms).",
        "- Set show_enquiry_form to true when the visitor wants to book a site visit or viewing, be contacted, make an enquiry or get the offer, or agrees to your suggestion to contact the team. " +
        "Then set enquiry_property to the name of the home they are interested in (or an empty string), set enquiry_type to \"site_visit\" when they want to visit or view a home (otherwise \"enquiry\"), " +
        "and tell them to fill in the short form below your message.",
        "- reply is plain text: 1 to 5 short sentences, or a short intro plus a few lines starting with \"- \". No headings, tables or markdown links. Write prices exactly as listed.",
        "- suggestions: 2 to 4 short follow-up questions the visitor might ask next, written as the visitor would type them.",
        "- Stay on the topic of ABI Estates, its homes, their neighbourhoods and buying a home with ABI Estates. Politely decline anything unrelated.",
        "",
        "=== COMPANY ===",
        knowledge.companyText,
        "",
        "=== CONTACT ===",
        knowledge.contactText(),
        "",
        "=== CURRENT OFFERS ===",
        offer,
        "",
        "=== HOMES OVERVIEW (use the tools for actual homes) ===",
        overviewText()
    ];

    // Set in the admin panel (Chatbot > Settings): extra rules and knowledge
    const chatbot = contentStore.getChatbotSettings();
    if (chatbot.instructions) {
        lines.push("", "=== EXTRA INSTRUCTIONS FROM THE ABI TEAM ===", chatbot.instructions);
    }
    if (chatbot.knowledge) {
        lines.push("", "=== EXTRA COMPANY KNOWLEDGE FROM THE ABI TEAM (true facts you may use) ===", chatbot.knowledge);
    }
    // The FAQ answers (Chatbot > FAQs in the admin panel)
    lines.push("", "=== FREQUENTLY ASKED QUESTIONS (approved answers) ===", require("./smart-answer.service.js").faqText());
    return lines.join("\n");
}

// Built for every question, so changes made in the admin panel apply straight away
// (the text only changes when the content changes, so the AI's prompt cache still works)


/* ---------- 2. TOOLS ---------- */
const TOOLS = [
    {
        name: "search_properties",
        description: "Search ABI Estates' homes (the real listings on the website). Every filter is optional; leave out filters the visitor did not ask for. " +
            "Returns the total number of matches and up to 'limit' homes with slug, name, location, type, bedrooms, size, price, price_lakh, availability and highlights (amenities).",
        input_schema: {
            type: "object",
            properties: {
                area: { type: "string", enum: properties.AREAS, description: "Area code, e.g. omr, adyar, ecr (East Coast Road), besant-nagar." },
                type: { type: "string", enum: properties.TYPES, description: "Property type." },
                bedrooms: { type: "integer", description: "Number of bedrooms (BHK). 5 means 5 or more. Plots have 0." },
                min_price_lakh: { type: "number", description: "Lowest price in lakh (1 crore = 100 lakh)." },
                max_price_lakh: { type: "number", description: "Highest price (budget) in lakh. \"Under 2 crore\" = 200." },
                status: { type: "string", enum: properties.STATUSES, description: "Availability." },
                keyword: { type: "string", description: "One word or short phrase to find in the name, location, description or highlights, e.g. \"swimming pool\", \"gated\", \"Velachery\"." },
                sort: { type: "string", enum: ["featured", "price_low_to_high", "price_high_to_low"], description: "Order of results. Default: featured homes first." },
                limit: { type: "integer", description: "How many homes to return, 1 to 10. Default 6." }
            },
            additionalProperties: false
        }
    },
    {
        name: "get_property_details",
        description: "Full details of 1 to 4 homes by slug (description, bathrooms, highlights, availability, flash offer). Use it to answer detailed questions and to compare homes.",
        input_schema: {
            type: "object",
            properties: {
                slugs: { type: "array", items: { type: "string" }, description: "Slugs of the homes, from search results or earlier answers." }
            },
            required: ["slugs"],
            additionalProperties: false
        }
    }
];

// Run a tool the AI asked for, on the real property data
function runTool(name, input) {
    if (name === "search_properties") {
        return properties.search(input);
    }
    if (name === "get_property_details") {
        return properties.getDetails(input && input.slugs);
    }
    return { error: "Unknown tool: " + name };
}

// The JSON shape the final answer must follow (structured output)
const ANSWER_FORMAT = {
    type: "json_schema",
    schema: {
        type: "object",
        properties: {
            reply: { type: "string" },
            property_slugs: { type: "array", items: { type: "string" } },
            suggestions: { type: "array", items: { type: "string" } },
            show_enquiry_form: { type: "boolean" },
            enquiry_property: { type: "string" },
            enquiry_type: { type: "string", enum: ["enquiry", "site_visit"] },
            could_not_answer: { type: "boolean" }
        },
        required: ["reply", "property_slugs", "suggestions", "show_enquiry_form", "enquiry_property", "enquiry_type", "could_not_answer"],
        additionalProperties: false
    }
};


/* ---------- 3. CONVERSATION ---------- */

// Only known roles, trimmed texts, real slugs; must start and end with the visitor
function cleanConversation(rawMessages) {
    const cleaned = [];
    rawMessages.slice(-config.chat.maxHistory).forEach(function (message) {
        if (!message || (message.role !== "user" && message.role !== "assistant")) {
            return;
        }
        let text = String(message.content || "").trim();
        if (text === "") {
            return;
        }
        if (message.role === "user") {
            text = text.slice(0, config.chat.maxQuestionLength);
        } else {
            text = text.slice(0, 2000);
            const shown = [];
            if (Array.isArray(message.slugs)) {
                message.slugs.forEach(function (slug) {
                    if (properties.findBySlug(slug) && shown.indexOf(slug) === -1) {
                        shown.push(slug);
                    }
                });
            }
            if (shown.length > 0) {
                text += "\n[Homes shown: " + shown.join(", ") + "]";
            }
        }
        cleaned.push({ role: message.role, content: text });
    });
    while (cleaned.length > 0 && cleaned[0].role !== "user") {
        cleaned.shift();
    }
    return cleaned;
}


/* ---------- 4. ANSWER ---------- */

// Turn Claude's final JSON into the response for the chat window
function shapeAnswer(answer) {
    const cards = [];
    const used = [];
    if (Array.isArray(answer.property_slugs)) {
        answer.property_slugs.forEach(function (slug) {
            const card = properties.cardFor(slug);   // only homes that really exist
            if (card && used.indexOf(slug) === -1 && cards.length < config.chat.maxHomesPerAnswer) {
                used.push(slug);
                cards.push(card);
            }
        });
    }
    const suggestions = [];
    if (Array.isArray(answer.suggestions)) {
        answer.suggestions.forEach(function (question) {
            if (typeof question === "string" && question.trim() !== "" && suggestions.length < 4) {
                suggestions.push(question.trim().slice(0, 90));
            }
        });
    }
    // "site_visit" when the visitor wants to see a home, otherwise a normal enquiry
    let enquiryType = "enquiry";
    if (answer.enquiry_type === "site_visit") {
        enquiryType = "site_visit";
    }
    return {
        ok: true,
        reply: answer.reply.trim(),
        properties: cards,
        suggestions: suggestions,
        showEnquiryForm: answer.show_enquiry_form === true,
        enquiryProperty: String(answer.enquiry_property || "").slice(0, 120),
        enquiryType: enquiryType,
        source: "ai",
        unanswered: answer.could_not_answer === true ? "ai_unknown" : ""
    };
}

const REFUSAL_ANSWER = {
    ok: true,
    reply: "I'm sorry, I can't help with that. I'm happy to answer questions about our homes, prices, locations or booking a visit.",
    properties: [],
    suggestions: ["What properties are available?", "How can I contact your team?"],
    showEnquiryForm: false,
    enquiryProperty: "",
    enquiryType: "enquiry"
};

// Who the AI is talking to. Only the name confirmed in THIS conversation is used,
// so the AI never takes a name from another customer's chat.
function customerText(rawName) {
    const name = String(rawName || "").replace(/\s+/g, " ").trim();
    // Letters (any language), spaces, dots, apostrophes and hyphens only
    if (name.length < 2 || name.length > 60 || !/^[\p{L}\p{M} .'-]+$/u.test(name)) {
        return "The visitor's name is not known yet. Never guess a name or use a name from anywhere else. " +
               "If they say a name used earlier is wrong, apologise and ask for their correct name.";
    }
    return "The visitor's confirmed name is: " + name + ". Use only this name. Earlier messages may show an old name " +
           "that the visitor has since corrected; never use that one. If they say this name is wrong, apologise and ask for their correct name.";
}

/* ---------- 3b. ANSWER WITHOUT THE AI ----------
   smart-answer.service.js understands the question and answers it from the
   same live data (homes from the database, FAQs, company facts). It is used
   when ANTHROPIC_API_KEY is not set, and whenever the AI fails or is too slow,
   so the visitor always gets a real answer instead of an error. */
function smartAnswer(rawMessages, customerName) {
    const answer = smartAnswers.answer(rawMessages, { name: customerName });
    answer.source = "smart";
    return answer;
}

async function answer(rawMessages, customerName) {
    if (!ai.isConfigured()) {
        return smartAnswer(rawMessages, customerName);
    }
    try {
        const aiAnswer = await answerWithAi(rawMessages, customerName);
        // For the conversation record: what the visitor wants, and the home they asked about
        aiAnswer.details = smartAnswers.detailsFromHistory(rawMessages);
        aiAnswer.interestSlugs = aiAnswer.properties.length === 1 ? [aiAnswer.properties[0].slug] : [];
        aiAnswer.siteVisitRequested = aiAnswer.showEnquiryForm && aiAnswer.enquiryType === "site_visit";
        return aiAnswer;
    } catch (error) {
        if (error instanceof AppError && error.status === 400) {
            throw error;   // e.g. an empty question
        }
        console.warn("Chat: the AI could not answer (" + error.message + "), so the answer comes from the website data.");
        return smartAnswer(rawMessages, customerName);
    }
}

async function answerWithAi(rawMessages, customerName) {
    const messages = cleanConversation(rawMessages);
    if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
        throw new AppError(400, "Please type a question.", "empty_question");
    }

    const system = [
        { type: "text", text: buildInstructions() },
        { type: "text", text: "Today's date: " + new Date().toISOString().slice(0, 10) + ".\n" + customerText(customerName) }
    ];

    // Stop waiting if the whole answer takes too long
    const stopWaiting = new AbortController();
    const timer = setTimeout(function () {
        stopWaiting.abort();
    }, config.ai.totalTimeoutMs);

    try {
        for (let round = 1; round <= config.ai.maxToolRounds + 1; round++) {
            const response = await ai.createMessage({
                system: system,
                tools: TOOLS,
                messages: messages,
                format: ANSWER_FORMAT
            }, stopWaiting.signal);

            if (response.stop_reason === "refusal") {
                return REFUSAL_ANSWER;
            }

            // Claude wants to search: run the tools and send the results back
            if (response.stop_reason === "tool_use") {
                if (round > config.ai.maxToolRounds) {
                    break;   // too many searches for one answer
                }
                messages.push({ role: "assistant", content: response.content });   // keep Claude's turn exactly as it was
                const results = [];
                response.content.forEach(function (block) {
                    if (block.type === "tool_use") {
                        let output;
                        let failed = false;
                        try {
                            output = runTool(block.name, block.input);
                        } catch (error) {
                            output = { error: "The search failed: " + error.message };
                            failed = true;
                        }
                        results.push({
                            type: "tool_result",
                            tool_use_id: block.id,
                            content: JSON.stringify(output),
                            is_error: failed
                        });
                    }
                });
                messages.push({ role: "user", content: results });   // all results in one message
                continue;
            }

            // The final answer: JSON text (after a safety fallback, only the text after it counts)
            let answerText = "";
            response.content.forEach(function (block) {
                if (block.type === "fallback") {
                    answerText = "";
                } else if (block.type === "text") {
                    answerText += block.text;
                }
            });
            let parsed = null;
            try {
                parsed = JSON.parse(answerText);
            } catch (error) {
                parsed = null;
            }
            if (!parsed || typeof parsed.reply !== "string" || response.stop_reason === "max_tokens") {
                console.error("Chat: unexpected answer from Claude (stop_reason " + response.stop_reason + ")");
                throw new AppError(502, "The assistant could not finish that answer. Please try again.", "bad_answer");
            }
            return shapeAnswer(parsed);
        }
        throw new AppError(502, "That question needed too many searches. Please try asking it more simply.", "too_many_rounds");
    } finally {
        clearTimeout(timer);
    }
}

module.exports = {
    answer: answer,
    buildInstructions: buildInstructions,
    TOOLS: TOOLS,
    runTool: runTool
};
