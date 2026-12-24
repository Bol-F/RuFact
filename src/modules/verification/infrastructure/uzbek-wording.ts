import { createAbortScope } from "#src/platform/http/abort-scope.ts";
import { readBoundedText } from "#src/platform/http/bounded-text.ts";
import { createMlServiceAuthorization } from "./ml-service-auth.ts";

/**
 * The model server's warning about the wording of an Uzbek text. It is advice for Gemini and never
 * evidence: the server still needs an exact quote from a source to support or contradict a claim.
 */

// The check runs beside the search, so it must never hold the answer up.
const TIMEOUT_MS = 2_500;
const MAX_RESPONSE_BYTES = 4_000;

/**
 * What each sign in ml/src/rufact_ml/uzbek_signs.py means. The model server sends only these names,
 * so none of its own text can reach the prompt.
 */
export const UZBEK_SIGN_PHRASES: Readonly<Record<string, string>> = {
  asks_for_card_or_code: "asks the reader to send a card number, code or password",
  says_you_won: "says the reader has won a prize",
  promises_easy_money: "promises easy money",
  threatens_if_not_forwarded: "threatens trouble unless the message is sent on",
  promises_free_things: "promises free money or goods",
  hurries_the_reader: "hurries the reader",
  asks_to_forward: "asks to forward it",
  asks_to_register_or_open_a_link: "asks to open a link or register",
  unnamed_source: "cites a source nobody can check",
  says_it_is_hidden: "says something is being hidden",
  shock_headline: "uses a shock word",
  claims_certainty: "insists it is proven",
};
const MODEL_PHRASE = "reads like the rumours and spam a style model learned from";

/** Why the reply warns, in fixed phrases. Empty for no warning or a reply that is not understood. */
export function uzbekWarningPhrases(reply: unknown): string[] {
  if (!reply || typeof reply !== "object") return [];
  const { warns, signs, modelSure } = reply as Record<string, unknown>;
  if (warns !== true || !Array.isArray(signs)) return [];
  const phrases = Object.entries(UZBEK_SIGN_PHRASES)
    .filter(([name]) => signs.includes(name))
    .map(([, phrase]) => phrase);
  if (modelSure === true) phrases.push(MODEL_PHRASE);
  return phrases;
}

interface UzbekWarningRequest {
  text: string;
  /** ML_API_URL, the full address of /predict; the check is its neighbour /uz-check. */
  mlApiUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** Any failure means no warning: the source check carries on as it would without the model server. */
export async function requestUzbekWarnings({
  text, mlApiUrl, signal, fetchImpl = fetch,
}: UzbekWarningRequest): Promise<string[]> {
  const abortScope = createAbortScope(signal, TIMEOUT_MS);
  try {
    const body = JSON.stringify({ text });
    const authorization = createMlServiceAuthorization(body, undefined, "/uz-check");
    const response = await fetchImpl(new URL("uz-check", mlApiUrl), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${authorization.token}`,
        "Content-Type": "application/json",
        "X-Request-ID": authorization.requestId,
      },
      body,
      cache: "no-store",
      redirect: "error",
      signal: abortScope.signal,
    });
    if (!response.ok) return [];
    return uzbekWarningPhrases(JSON.parse(await readBoundedText(response, {
      maxBytes: MAX_RESPONSE_BYTES,
      signal: abortScope.signal,
    })));
  } catch {
    return [];
  } finally {
    abortScope.cleanup();
  }
}
