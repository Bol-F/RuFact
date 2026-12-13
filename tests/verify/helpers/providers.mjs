// Deterministic provider fakes for tests/verify: fetch, Tavily, Gemini, CBU, Telegram, Redis, clock and env.
//
// Response shapes follow R2 (v5-design/R2-apis.md, read 2026-12-13). Every value is synthetic: no real key,
// token, user text or network call. Server cores take fetch, env, clock and storage as parameters, so tests
// pass these fakes in explicitly; tests/verify/helpers/no-network.mjs fails any test that reaches the network.

// ------------------------------------------------------------------ fetch

export function jsonResponse(body, init = {}) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
}

export function textResponse(text, init = {}) {
  return new Response(text, {
    status: init.status ?? 200,
    headers: { "content-type": "text/plain; charset=utf-8", ...(init.headers ?? {}) },
  });
}

function abortError(signal) {
  return signal?.reason ?? new DOMException("This operation was aborted", "AbortError");
}

/** A promise that settles only when the request is aborted: a provider that never answers. */
export function hangingResponse() {
  return new Promise(() => {});
}

/**
 * A fetch stand-in. `handler(call)` returns a Response (or a promise of one). Every call is recorded with its
 * URL, method, lower-cased headers and body (parsed as JSON when possible). An AbortSignal is honoured: an
 * aborted request rejects with the signal's reason, as the real fetch does.
 */
export function createFakeFetch(handler) {
  const calls = [];
  async function fakeFetch(input, init = {}) {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = String(init.method ?? input?.method ?? "GET").toUpperCase();
    const headers = Object.fromEntries(new Headers(init.headers ?? input?.headers ?? {}).entries());
    const body = init.body ?? null;
    let json = null;
    if (typeof body === "string") {
      try {
        json = JSON.parse(body);
      } catch {
        json = null;
      }
    }
    const call = { url, method, headers, body, json };
    calls.push(call);
    const signal = init.signal;
    if (signal?.aborted) throw abortError(signal);
    const pending = Promise.resolve().then(() => handler(call));
    if (!signal) return pending;
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(abortError(signal));
      signal.addEventListener("abort", onAbort, { once: true });
      pending.then(
        (response) => {
          signal.removeEventListener("abort", onAbort);
          resolve(response);
        },
        (error) => {
          signal.removeEventListener("abort", onAbort);
          reject(error);
        },
      );
    });
  }
  return { fetch: fakeFetch, calls };
}

/** Routes by URL prefix or predicate; an unmatched request is a test bug and throws. */
export function routeFetch(routes) {
  return createFakeFetch((call) => {
    for (const route of routes) {
      const matched = typeof route.match === "string" ? call.url.startsWith(route.match) : route.match(call);
      if (matched) return route.respond(call);
    }
    const target = new URL(call.url);
    throw new Error(`No fake route for ${call.method} ${target.origin}${target.pathname}`);
  });
}

// ------------------------------------------------------------------ Tavily (R2 §3.1)

export const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
export const TAVILY_EXTRACT_URL = "https://api.tavily.com/extract";

/** Error statuses Tavily documents; every one of them must stay "check unavailable". */
export const TAVILY_ERROR_STATUSES = Object.freeze([400, 401, 422, 429, 432, 433, 434, 500]);

const TAVILY_ERROR_MESSAGES = Object.freeze({
  400: "Bad request",
  401: "Unauthorized: missing or invalid API key",
  422: "Unprocessable entity",
  429: "Too many requests",
  432: "This request exceeds your plan's set usage limit",
  433: "This request exceeds the pay-as-you-go limit",
  434: "Live fetching is unavailable due to high demand",
  500: "Internal server error",
});

export function tavilyResult(overrides = {}) {
  return {
    title: "Rasmiy valyuta kurslari",
    url: "https://cbu.uz/oz/arkhiv-kursov-valyut/",
    content: "Markaziy bank 12.12.2026 uchun AQSH dollarining rasmiy kursini 12 172,12 soʻm etib belgiladi.",
    score: 0.81,
    published_date: null,
    ...overrides,
  };
}

export function tavilySearchBody({ query = "dollar kursi", results = [tavilyResult()], credits = 1 } = {}) {
  return { query, follow_up_questions: null, answer: null, images: [], results, response_time: 0.42, usage: { credits } };
}

export function tavilyExtractResult(overrides = {}) {
  return {
    url: "https://cbu.uz/oz/arkhiv-kursov-valyut/",
    raw_content: "Markaziy bank rasmiy kurslari. AQSH dollari: 12 172,12 soʻm (12.12.2026).",
    images: [],
    ...overrides,
  };
}

/** Extract answers 200 even when some URLs failed: both lists must be checked. */
export function tavilyExtractBody({ results = [tavilyExtractResult()], failedResults = [], credits = 1 } = {}) {
  const body = { results, failed_results: failedResults, response_time: 1.1 };
  return credits === null ? body : { ...body, usage: { credits } };
}

export function tavilyErrorResponse(status) {
  const message = TAVILY_ERROR_MESSAGES[status] ?? "Error";
  return jsonResponse({ detail: { error: message } }, { status, headers: status === 429 ? { "retry-after": "30" } : {} });
}

// ------------------------------------------------------------------ Gemini (R2 §2)

export const GEMINI_GENERATE_URL_PREFIX = "https://generativelanguage.googleapis.com/";

export function geminiUsage(overrides = {}) {
  return {
    promptTokenCount: 812,
    cachedContentTokenCount: 0,
    candidatesTokenCount: 143,
    toolUsePromptTokenCount: 0,
    thoughtsTokenCount: 0,
    totalTokenCount: 955,
    ...overrides,
  };
}

/** A generateContent envelope whose only part is `payload` (serialised when it is not a string). */
export function geminiBody(payload, { finishReason = "STOP", usage = {} } = {}) {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  return {
    candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason, index: 0 }],
    usageMetadata: geminiUsage(usage),
    modelVersion: "gemini-test-model",
  };
}

export function geminiBlockedBody(blockReason = "SAFETY") {
  return { promptFeedback: { blockReason }, usageMetadata: geminiUsage({ candidatesTokenCount: 0, totalTokenCount: 812 }) };
}

/** A response cut off by maxOutputTokens: the JSON inside is incomplete. */
export function geminiTruncatedBody(partialText = '{"claims":[{"quote":"Dollar kur') {
  return geminiBody(partialText, { finishReason: "MAX_TOKENS" });
}

// ------------------------------------------------------------------ CBU rates (R2 §5, synthetic values)

export const CBU_RATES_URL = "https://cbu.uz/uz/arkhiv-kursov-valyut/json/";

/** One row of the CBU JSON: every field is a string except id; Date is DD.MM.YYYY. */
export function cbuRate(overrides = {}) {
  return {
    id: 69,
    Code: "840",
    Ccy: "USD",
    CcyNm_RU: "Доллар США",
    CcyNm_UZ: "AQSH dollari",
    CcyNm_UZC: "АҚШ доллари",
    CcyNm_EN: "US Dollar",
    Nominal: "1",
    Rate: "12172.12",
    Diff: "24.41",
    Date: "12.12.2026",
    ...overrides,
  };
}

export function cbuRatesBody(date = "12.12.2026") {
  return [
    cbuRate({ Date: date }),
    cbuRate({ id: 21, Code: "978", Ccy: "EUR", CcyNm_RU: "Евро", CcyNm_UZ: "EVRO", CcyNm_UZC: "ЕВРО", CcyNm_EN: "Euro", Rate: "12801.55", Diff: "-11.30", Date: date }),
    cbuRate({ id: 57, Code: "643", Ccy: "RUB", CcyNm_RU: "Российский рубль", CcyNm_UZ: "Rossiya rubli", CcyNm_UZC: "Россия рубли", CcyNm_EN: "Russian Ruble", Rate: "155.20", Diff: "0.84", Date: date }),
    cbuRate({ id: 34, Code: "360", Ccy: "IDR", CcyNm_RU: "Индонезийская рупия", CcyNm_UZ: "Indoneziya rupiyasi", CcyNm_UZC: "Индонезия рупияси", CcyNm_EN: "Indonesian Rupiah", Nominal: "10", Rate: "7.48", Diff: "0.01", Date: date }),
  ];
}

// ------------------------------------------------------------------ Telegram (R2 §6)

/** A private-chat update with a post the user forwarded from a channel (MessageOriginChannel). */
export function telegramForwardedPost({ chatId = -1001234567890, date = 1765497600, messageId = 42, text = "Test xabar" } = {}) {
  return {
    update_id: 100001,
    message: {
      message_id: 7,
      date: date + 60,
      chat: { id: 555000111, type: "private" },
      from: { id: 555000111, is_bot: false, first_name: "Test" },
      text,
      forward_origin: { type: "channel", date, chat: { id: chatId, type: "channel", title: "Test channel" }, message_id: messageId },
    },
  };
}

// ------------------------------------------------------------------ clock and env

export const DEFAULT_TEST_NOW = Date.UTC(2026, 11, 13, 7, 0, 0);

export function createFakeClock(start = DEFAULT_TEST_NOW) {
  let current = start;
  return {
    now: () => current,
    advance(ms) {
      current += ms;
      return current;
    },
    set(ms) {
      current = ms;
    },
  };
}

/** A frozen environment object; nothing is read from process.env. */
export function fakeEnv(overrides = {}) {
  return Object.freeze({ NODE_ENV: "test", ...overrides });
}

// ------------------------------------------------------------------ Redis (subset of @upstash/redis)

/**
 * An in-memory Redis with the commands the pipeline uses: get, set (ex, px, nx, xx), del, exists, mget,
 * incr, incrby, decrby, expire, ttl, and pipeline()/multi() with exec(). Expiry follows the fake clock.
 * `commands` records [command, key] pairs so tests can check that key names never carry user text.
 */
export function createMemoryRedis({ clock = createFakeClock() } = {}) {
  const store = new Map();
  const commands = [];
  const live = (key) => {
    const item = store.get(key);
    if (!item) return undefined;
    if (item.expiresAt !== null && item.expiresAt <= clock.now()) {
      store.delete(key);
      return undefined;
    }
    return item;
  };
  const note = (command, key) => commands.push([command, key]);

  const redis = {
    async get(key) {
      note("get", key);
      return live(key)?.value ?? null;
    },
    async set(key, value, options = {}) {
      note("set", key);
      const existing = live(key);
      if (options.nx && existing) return null;
      if (options.xx && !existing) return null;
      let expiresAt = null;
      if (options.ex) expiresAt = clock.now() + options.ex * 1_000;
      else if (options.px) expiresAt = clock.now() + options.px;
      else if (options.keepTtl) expiresAt = existing?.expiresAt ?? null;
      store.set(key, { value, expiresAt });
      return "OK";
    },
    async del(...keys) {
      let removed = 0;
      for (const key of keys) {
        note("del", key);
        if (live(key)) removed += 1;
        store.delete(key);
      }
      return removed;
    },
    async exists(...keys) {
      return keys.filter((key) => {
        note("exists", key);
        return live(key) !== undefined;
      }).length;
    },
    async mget(...keys) {
      return keys.map((key) => {
        note("mget", key);
        return live(key)?.value ?? null;
      });
    },
    async incrby(key, increment) {
      note("incrby", key);
      const existing = live(key);
      const value = Number(existing?.value ?? 0) + increment;
      if (!Number.isSafeInteger(value)) throw new Error("ERR value is not an integer or out of range");
      store.set(key, { value, expiresAt: existing?.expiresAt ?? null });
      return value;
    },
    async incr(key) {
      return redis.incrby(key, 1);
    },
    async decrby(key, decrement) {
      return redis.incrby(key, -decrement);
    },
    async expire(key, seconds) {
      note("expire", key);
      const existing = live(key);
      if (!existing) return 0;
      existing.expiresAt = clock.now() + seconds * 1_000;
      return 1;
    },
    async ttl(key) {
      note("ttl", key);
      const existing = live(key);
      if (!existing) return -2;
      if (existing.expiresAt === null) return -1;
      return Math.ceil((existing.expiresAt - clock.now()) / 1_000);
    },
    pipeline() {
      const queued = [];
      const chain = new Proxy(
        {},
        {
          get(_target, property) {
            if (property === "exec") return async () => {
              const results = [];
              for (const [name, args] of queued) results.push(await redis[name](...args));
              return results;
            };
            if (typeof redis[property] !== "function" || property === "pipeline" || property === "multi") return undefined;
            return (...args) => {
              queued.push([property, args]);
              return chain;
            };
          },
        },
      );
      return chain;
    },
    multi() {
      return redis.pipeline();
    },
  };

  return {
    redis,
    commands,
    clock,
    keys: () => [...store.keys()].filter((key) => live(key) !== undefined).sort(),
  };
}
