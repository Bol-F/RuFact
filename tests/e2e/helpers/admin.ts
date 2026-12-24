import { createHash, createHmac } from "node:crypto";
import { expect, type BrowserContext, type Page, type Request, type Response } from "@playwright/test";
import { hasAgreed } from "../../../src/modules/privacy/domain/agreement.ts";
import type { CloudHistory } from "../../../src/modules/account/domain/history-payload.ts";
import { issueSession, newSession, readTicket, SESSION_COOKIE } from "../../../src/modules/account/server/session.ts";

// Made-up values that playwright.config.ts gives to the test server. None of them exists anywhere else.
export const TEST_BOT_TOKEN = "playwright-bot-token-not-for-live-traffic";
export const TEST_SESSION_SECRET = "playwright-only-session-secret-with-at-least-32-bytes";
export const TEST_ADMIN_ID = 777000111;
/** One account may sign in ten times a minute, so the many sign-ins of the accounts tests belong to an admin of each project's own. */
export const ACCOUNTS_ADMIN_IDS = { desktop: 777000112, mobile: 777000113 };
export const TEST_VISITOR_ID = 777000222;

/** What the bot's button brings back to the site, signed the way Telegram signs it. */
export function telegramReturn(id: number, name: string) {
  const fields: Record<string, string> = { id: String(id), first_name: name, auth_date: String(Math.floor(Date.now() / 1000)) };
  const signed = Object.keys(fields).sort().map(key => `${key}=${fields[key]}`).join("\n");
  const key = createHash("sha256").update(TEST_BOT_TOKEN).digest();
  return new URLSearchParams({ ...fields, hash: createHmac("sha256", key).update(signed).digest("hex") });
}

/**
 * Does something and waits until no request of the page to the site is on its way. In development React sends a sign-in,
 * and the reads after it, twice, and the second answer must not arrive in the next step of a test.
 */
export async function untilQuiet(page: Page, step: () => unknown) {
  const open = new Set<Request>();
  let last = Date.now();
  const starts = (request: Request) => { if (new URL(request.url()).pathname.startsWith("/api/")) { open.add(request); last = Date.now(); } };
  const ends = (request: Request) => { if (open.delete(request)) last = Date.now(); };
  // An answer counts from its first line: the page does not read every body, and then "requestfinished" never comes.
  const answered = (response: Response) => ends(response.request());
  page.on("request", starts).on("response", answered).on("requestfailed", ends);
  await step();
  last = Date.now();
  await expect.poll(() => open.size === 0 && Date.now() - last > 400).toBe(true);
  page.off("request", starts).off("response", answered).off("requestfailed", ends);
}

/** Holds the site's answer to a sign-in back until the returned step is done, which waits for the answer. */
export async function holdSignIn(page: Page) {
  let answer = () => {};
  const held = new Promise<void>(resolve => { answer = resolve; });
  await page.route("**/api/auth/telegram", async route => { await held; await route.fallback(); });
  return async () => {
    const answered = page.waitForResponse("**/api/auth/telegram");
    answer();
    return answered;
  };
}

/** Opens a page and waits until React has taken it over. A click on the server's HTML before that is lost. */
export async function openReady(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("[data-profile-trigger]:visible").first()).toBeEnabled();
}

/** Comes back from Telegram to a page that signs in by itself, and waits until everything that follows has happened. */
export const comeBack = (page: Page, address: string) => untilQuiet(page, async () => {
  const answered = page.waitForResponse("**/api/auth/telegram");
  await page.goto(address);
  await answered;
});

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
export async function mockAccount(page: Page, id: number, admin: boolean, available = true, saving?: CloudHistory["saving"]) {
  await page.route("**/api/history", async route => {
    const agreed = hasAgreed((await page.context().cookies()).map(({ name, value }) => `${name}=${value}`).join("; "));
    return route.fulfill({ json: {
      available, signedIn: true, id: await signedInHere(page.context()) ?? id, ...(admin ? { admin: true } : {}), saving: saving ?? (agreed ? "on" : "agree"), checks: [], chats: [],
    } });
  });
}

/** A fresh sign-in, straight from Telegram, with the box ticked for it if this browser has agreed. For the admin it opens the panel too, and closes it in every other browser. */
export async function signInWithTelegram(context: BrowserContext, id: number, name: string, baseURL: string) {
  const answer = await context.request.post("/api/auth/telegram", {
    headers: { origin: baseURL, "sec-fetch-site": "same-origin" }, data: { ...Object.fromEntries(telegramReturn(id, name)), ticked: true },
  });
  if (!answer.ok()) throw new Error(`Signing in failed: ${answer.status()}`);
}
