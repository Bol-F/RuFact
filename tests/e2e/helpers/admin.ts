import { createHash, createHmac } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { issueSession, newSession, readTicket, SESSION_COOKIE } from "../../../src/modules/account/server/session.ts";

// Made-up values that playwright.config.ts gives to the test server. None of them exists anywhere else.
export const TEST_BOT_TOKEN = "playwright-bot-token-not-for-live-traffic";
export const TEST_SESSION_SECRET = "playwright-only-session-secret-with-at-least-32-bytes";
export const TEST_ADMIN_ID = 777000111;
export const TEST_VISITOR_ID = 777000222;

/** What the bot's button brings back to the site, signed the way Telegram signs it. */
export function telegramReturn(id: number, name: string) {
  const fields: Record<string, string> = { id: String(id), first_name: name, auth_date: String(Math.floor(Date.now() / 1000)) };
  const signed = Object.keys(fields).sort().map(key => `${key}=${fields[key]}`).join("\n");
  const key = createHash("sha256").update(TEST_BOT_TOKEN).digest();
  return new URLSearchParams({ ...fields, hash: createHmac("sha256", key).update(signed).digest("hex") });
}

/** The ordinary 400-day sign-in, without the panel's own. Telegram confirmed it `minutesAgo`. */
export async function signedInAs(context: BrowserContext, id: number, baseURL: string, minutesAgo = 0) {
  const ticket = { ...newSession(id, Date.now()), started: Date.now() - minutesAgo * 60_000 };
  await context.addCookies([{ name: SESSION_COOKIE, value: issueSession(ticket, Date.now(), TEST_SESSION_SECRET), url: baseURL, httpOnly: true, sameSite: "Lax" }]);
}

/** Whose sign-in this browser holds. */
export async function signedInHere(context: BrowserContext) {
  const cookie = (await context.cookies()).find(({ name }) => name === SESSION_COOKIE);
  return readTicket(cookie?.value, Date.now(), TEST_SESSION_SECRET)?.id ?? null;
}

/** The test server runs without a database, so the account page needs its answer from here. Like the server, it names whoever is signed in by now. */
export async function mockAccount(page: Page, id: number, admin: boolean, available = true) {
  await page.route("**/api/history", async route => route.fulfill({
    json: { available, signedIn: true, id: await signedInHere(page.context()) ?? id, ...(admin ? { admin: true } : {}), enabled: false, checks: [], chats: [] },
  }));
}

/** A fresh sign-in, straight from Telegram. For the admin it opens the panel too, and closes it in every other browser. */
export async function signInWithTelegram(context: BrowserContext, id: number, name: string, baseURL: string) {
  const answer = await context.request.post("/api/auth/telegram", {
    headers: { origin: baseURL, "sec-fetch-site": "same-origin" }, data: Object.fromEntries(telegramReturn(id, name)),
  });
  if (!answer.ok()) throw new Error(`Signing in failed: ${answer.status()}`);
}
