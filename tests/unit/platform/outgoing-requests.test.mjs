import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { requestGeminiAssessment } from "#src/modules/verification/infrastructure/gemini-judge.ts";
import { writeSearchQuery } from "#src/modules/verification/infrastructure/query-writer.ts";
import { contradictionShares } from "#src/modules/verification/infrastructure/second-judge.ts";
import { requestTavilyEvidence } from "#src/modules/verification/infrastructure/tavily-search.ts";
import { requestUzbekWarnings } from "#src/modules/verification/infrastructure/uzbek-wording.ts";
import { privateChatName, sendMessage, sendTyping } from "#src/modules/telegram/infrastructure/bot-api.ts";
import { createTelegramSupportProvider } from "#src/modules/billing/infrastructure/telegram-payments.ts";
import { loadFile } from "../../helpers/load-route.mjs";

// Every service is at a fixed address, so a redirect is never expected. Following one would send the key, the token or the
// visitor's text to an address that nobody chose.
const KEY = "test-only-key", BOT = ["123456789", "a_made_up_token_for_redirects"].join(":"), TEXT = "Samarqand shahri Toshkentdan katta.";
const evidence = { query: "q", sources: [{ id: "source-1", title: "Fixture", url: "https://example.org/a", content: "Toshkent Samarqanddan katta." }] };
Object.assign(process.env, { ML_API_JWT_SECRET: "test-only-service-secret-with-at-least-32-bytes", GEMINI_REVIEW_ENABLED: "true", GEMINI_API_KEY: KEY });

/** Answers like the real fetch when a server sends the caller elsewhere: it follows, unless it was told not to. */
function redirecting() {
  const asked = [], followed = [];
  return { asked, followed, fetch: async (url, init = {}) => {
    asked.push(String(url));
    if (init.redirect === "error") throw new TypeError("fetch failed", { cause: new Error("unexpected redirect") });
    followed.push(String(url).replace(BOT, "TOKEN"));
    return new Response("{}", { status: 500 });
  } };
}

const REQUESTS = {
  "the web search": fetchImpl => requestTavilyEvidence({ text: TEXT, apiKey: KEY, fetchImpl }),
  "the judge": fetchImpl => requestGeminiAssessment({ text: TEXT, apiKey: KEY, model: DEFAULT_GEMINI_MODEL, evidence, fetchImpl }),
  "the second look": fetchImpl => contradictionShares({ claims: [TEXT], evidence, apiKey: KEY, today: "2026-12-25", fetchImpl }),
  "the query writer": fetchImpl => writeSearchQuery({ claim: TEXT, from: "uz", language: "ru", apiKey: KEY, model: "writer", fetchImpl }),
  "the Uzbek wording check": fetchImpl => requestUzbekWarnings({ text: TEXT, mlApiUrl: "https://ml.example/predict", fetchImpl }),
  "the wording rating": async () => (await loadFile("src/modules/verification/server/style-rating.ts")).requestStyleRating("https://ml.example/predict", "Plain English text.", new AbortController().signal),
  "the chat": async () => (await loadFile("src/modules/chat/server/ai-chat.ts")).getAiChatReply([{ role: "user", content: "How does the site choose the pages it reads for me?" }], "en"),
  "the bot's typing sign": () => sendTyping(BOT, 42),
  "the name of a person in the bot": () => privateChatName(BOT, 42),
  "a message of the bot": () => sendMessage(BOT, { chat_id: 42, text: "Salom" }),
  "a payment": fetchImpl => createTelegramSupportProvider(BOT, fetchImpl).createInvoice({ title: "t", description: "d", payload: "p", amount: 1 }),
};

for (const [name, run] of Object.entries(REQUESTS)) {
  test(`${name} follows no redirect`, async t => {
    const server = redirecting();
    t.mock.method(globalThis, "fetch", server.fetch);
    // Some report the failure, others throw it. Here it only matters where the request went.
    await Promise.resolve(run(server.fetch)).catch(() => undefined);
    assert.ok(server.asked.length > 0, "the request was made");
    assert.deepEqual(server.followed, []);
  });
}
