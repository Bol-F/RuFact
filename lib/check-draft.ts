/** Carries a text from the chat to the check page, inside this browser tab only. It is never put in an address. */
export const CHECK_DRAFT_KEY = "rufact.check.draft";
const MAX_LENGTH = 5_000;

export function saveCheckDraft(text: string) {
  try { sessionStorage.setItem(CHECK_DRAFT_KEY, text.slice(0, MAX_LENGTH)); } catch { /* The person can still paste the text. */ }
}

/** Reads the text once: a later visit starts with an empty box. */
export function takeCheckDraft() {
  try {
    const text = sessionStorage.getItem(CHECK_DRAFT_KEY)?.slice(0, MAX_LENGTH) ?? "";
    sessionStorage.removeItem(CHECK_DRAFT_KEY);
    return text;
  } catch { return ""; }
}
