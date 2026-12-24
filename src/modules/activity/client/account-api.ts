import type { AccountView } from "../domain/account-view.ts";

export type AccountRequest = { action: "agree"; version: number; page: string; locale: string; model?: string } | { action: "withdraw" | "end-others" | "delete" } | { action: "end-session"; session: string };
export type AccountAnswer = { view: AccountView } | { signedOut: true } | { error: string };

/** Without a request it only reads. */
export async function accountRequest(change?: AccountRequest): Promise<AccountAnswer> {
  try {
    const response = await fetch("/api/account", {
      method: change ? "POST" : "GET", credentials: "same-origin", cache: "no-store",
      ...(change && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) }),
    });
    const answer = await response.json() as AccountView | { signedIn: false } | { error: string };
    if ("error" in answer) return answer;
    return answer.signedIn ? { view: answer } : { signedOut: true };
  } catch { return { error: "other" }; }
}
