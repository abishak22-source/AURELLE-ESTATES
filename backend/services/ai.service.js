/* =====================================================================
   AI SERVICE (backend/services/ai.service.js)

   The only file that talks to the AI provider: Anthropic's Claude API,
   through the official SDK (@anthropic-ai/sdk). The API key is read from
   backend/.env (ANTHROPIC_API_KEY) on the server - it never reaches the browser.
   ===================================================================== */
const AnthropicSDK = require("@anthropic-ai/sdk");
const config = require("../config");

const Anthropic = AnthropicSDK.default || AnthropicSDK;

// One client for the whole server (null when the API key is missing)
let client = null;
if (config.ai.isConfigured) {
    client = new Anthropic({
        apiKey: config.ai.apiKey,
        timeout: config.ai.requestTimeoutMs,   // milliseconds
        maxRetries: config.ai.maxRetries
    });
}

function isConfigured() {
    return client !== null;
}

/* Send one request to Claude and return its response.
   - system, tools, messages: the conversation (built by chat.service.js)
   - format: the JSON shape the final answer must follow
   - signal: lets the chat service stop waiting when the time is up */
async function createMessage(request, signal) {
    return client.beta.messages.create({
        model: config.ai.model,
        max_tokens: config.ai.maxTokens,
        // If Claude's safety check declines a question, Anthropic retries it on a
        // recommended fallback model instead of failing (server-side fallback).
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        // Prompt caching: the instructions, tools and earlier rounds are reused,
        // so follow-up requests cost less and answer faster.
        cache_control: { type: "ephemeral" },
        output_config: {
            effort: config.ai.effort,
            format: request.format
        },
        system: request.system,
        tools: request.tools,
        messages: request.messages
    }, { signal: signal });
}

module.exports = {
    Anthropic: Anthropic,          // for the error classes (Anthropic.RateLimitError, ...)
    isConfigured: isConfigured,
    createMessage: createMessage,
    // Tests can swap in their own client
    setClientForTests: function (testClient) {
        client = testClient;
    }
};
