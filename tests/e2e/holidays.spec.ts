import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { DECORATIONS } from "../../src/modules/holidays/domain/holiday.ts";
import { day, holidayNames, mockHoliday } from "./helpers/holidays";

const layer = (page: Page) => page.locator(".holiday");
/** How many animations run inside the decoration, or everywhere else on the page. */
const moving = (page: Page, where: "decoration" | "page" = "decoration") => page.evaluate(inside => document.getAnimations().filter(animation =>
  animation.playState === "running" && Boolean((animation.effect as KeyframeEffect).target?.closest(".holiday")) === inside).length, where === "decoration");
/** The title glides in when the page opens; places are compared after that. */
const settled = async (page: Page) => {
  await expect(page.locator("[data-profile-trigger]:visible").first()).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => moving(page, "page")).toBe(0);
};

for (const decoration of DECORATIONS) {
  test(`${decoration}: nothing on the page moves, every click and key goes through, and it can stand still`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (["error", "warning"].includes(message.type())) errors.push(message.text()); });
    const places = () => page.evaluate(() => [
      document.documentElement.scrollWidth, document.documentElement.scrollHeight,
      ...["#hero-heading", "#analysis-text", "footer"].map(selector => { const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect(); return [x, y, width, height].map(Math.round).join(" "); }),
    ]);
    await mockHoliday(page, null);
    await page.goto("/");
    await settled(page);
    const plain = await places();

    await mockHoliday(page, decoration);
    await page.reload();
    await expect(layer(page)).toHaveAttribute("data-decoration", decoration);
    await expect(layer(page)).toHaveAttribute("aria-hidden", "true");
    await settled(page);
    expect(await places()).toEqual(plain);
    expect(await moving(page)).toBeGreaterThan(0);

    // The graphics side moves everything alone. One movement it cannot take over would make the page redo its styles 60 times a second.
    const metrics = await page.context().newCDPSession(page);
    await metrics.send("Performance.enable");
    const styleRuns = async () => (await metrics.send("Performance.getMetrics")).metrics.find(({ name }) => name === "RecalcStyleCount")!.value;
    const before = await styleRuns();
    await page.waitForTimeout(500);
    expect(await styleRuns() - before).toBeLessThan(10);

    // The topmost thing under any point is always the page, never the decoration.
    const covered = await page.evaluate(() => {
      const points: string[] = [];
      for (let x = 5; x < innerWidth; x += 23) for (let y = 5; y < innerHeight; y += 23) if (document.elementFromPoint(x, y)?.closest(".holiday")) points.push(`${x},${y}`);
      return points;
    });
    expect(covered).toEqual([]);
    const box = (await page.locator("#analysis-text").boundingBox())!;
    await page.mouse.click(box.x + box.width - 40, box.y + 20);
    await page.keyboard.type("Toshkent poytaxt");
    await expect(page.locator("#analysis-text")).toHaveValue("Toshkent poytaxt");

    // The setting can change while the page is open.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => moving(page)).toBe(0);
    await expect(layer(page).locator(":scope > *").first()).toBeAttached();
    expect(errors).toEqual([]);
  });
}

test("a page reads the schedule once, as a file, and starts no work on the server", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") || pathname.endsWith(".json")) asked.push(pathname);
  });
  await mockHoliday(page, "crescent");
  for (const path of ["/", "/model"]) {
    await page.goto(path);
    await expect(layer(page)).toHaveCount(1);
    expect(asked.splice(0), path).toEqual(["/holidays.json"]);
  }
});

test("a drawing that cannot be loaded is left out, and the page keeps what was typed", async ({ page }) => {
  let typed = () => {}, connected = true, lost = 0;
  const ready = new Promise<void>(resolve => { typed = resolve; });
  await mockHoliday(page, "snow");
  await page.route("**/holidays.json", async route => { await ready; await route.fallback(); });
  await page.route("**/_next/**", route => { if (connected) return route.fallback(); lost += 1; return route.abort(); });
  await page.goto("/");
  await settled(page);
  await page.locator("#analysis-text").fill("Toshkent poytaxt");
  // The connection breaks just before the schedule arrives, and stays broken when the browser tries the drawing again.
  connected = false;
  typed();
  await expect.poll(() => lost).toBeGreaterThan(0);
  await page.waitForTimeout(1_500);
  await expect(page.locator("#analysis-text")).toHaveValue("Toshkent poytaxt");
  await expect(page.locator(".site-header")).toBeVisible();
  await expect(layer(page)).toHaveCount(0);
});

test("a visitor can switch decorations off for good and back on", async ({ page }) => {
  await mockHoliday(page, "snow");
  await page.goto("/profile");
  await expect(layer(page)).toHaveCount(1);
  const setting = page.getByRole("switch", { name: "Bayram bezagi" });
  await expect(page.getByTestId("profile-holidays")).toContainText(holidayNames.uz);
  await setting.click();
  await expect(layer(page)).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-holiday", /./u);
  const answered = page.waitForResponse("**/holidays.json");
  await page.goto("/");
  await answered;
  await expect(layer(page)).toHaveCount(0);
  await page.goto("/profile");
  await setting.click();
  await expect(layer(page)).toHaveCount(1);
});

test("outside a holiday the switch stays while it is being used, and the default settings switch decorations on", async ({ page }) => {
  await mockHoliday(page, null);
  await page.goto("/profile");
  await settled(page);
  const setting = page.getByRole("switch", { name: "Bayram bezagi" });
  await expect(setting).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("rufact.holidays", "off"));
  await page.reload();
  await setting.press("Space");
  await expect(setting).toBeChecked();
  await expect(setting).toBeFocused();
  await setting.press("Space");
  await expect(setting).not.toBeChecked();
  await page.getByTestId("profile-more").locator("summary").click();
  await page.getByRole("button", { name: "Standart sozlamalar" }).click();
  await expect(page.getByText("Standart sozlamalar tiklandi.")).toBeVisible();
  await expect(setting).toBeChecked();
});

test("the “not found” page stays readable when the site’s theme is not the device’s", async ({ page }) => {
  await mockHoliday(page, "snow");
  for (const [theme, device] of [["dark", "light"], ["light", "dark"]] as const) {
    await page.addInitScript(value => {
      localStorage.setItem("rufact.preferences.v1", JSON.stringify({ version: 1, font: "original", textSize: "normal", theme: value, topic: "general" }));
    }, theme);
    await page.emulateMedia({ colorScheme: device });
    await page.goto("/no-such-page");
    await expect(layer(page)).toHaveCount(1);
    const { text, ink, top } = await page.evaluate(() => {
      const sample = document.body.appendChild(document.createElement("i"));
      sample.style.color = "var(--ink)";
      const colours = { text: getComputedStyle(document.querySelector("h1")!).color, ink: getComputedStyle(sample).color, top: document.querySelector(".holiday-lights")!.getBoundingClientRect().top };
      sample.remove();
      return colours;
    });
    expect(text, `${theme} site on a ${device} device`).toBe(ink);
    expect(top, "this page has no header the lights could hang from").toBeLessThanOrEqual(0);
  }
});

test("the page is plain outside the holiday, in the chat, and when the schedule cannot be read", async ({ page }) => {
  const visit = async (path: string) => {
    const answered = page.waitForResponse("**/holidays.json");
    await page.goto(path);
    await answered;
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 300)));
  };
  for (const [from, to] of [[day(-9), day(-1)], [day(1), day(9)]]) {
    await mockHoliday(page, "blossom", from, to);
    await visit("/");
    await expect(layer(page)).toHaveCount(0);
  }
  await mockHoliday(page, "blossom");
  await visit("/chat");
  await expect(layer(page)).toHaveCount(0);
  await page.goto("/profile");
  await expect(layer(page)).toHaveCount(1);
  for (const answer of [{ status: 500, body: "" }, { status: 200, contentType: "application/json", body: "{\"holidays\":7}" }, { status: 200, body: "<html>" }]) {
    await page.route("**/holidays.json", route => route.fulfill(answer));
    await visit("/");
    await expect(layer(page)).toHaveCount(0);
    await expect(page.locator("#hero-heading")).toBeVisible();
  }
});

test("on a page left open, the decoration comes and goes at midnight in Tashkent", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-31T18:58:00Z") });
  await mockHoliday(page, "fireworks", "2027-01-01", "2027-01-01");
  await page.goto("/");
  await expect(page.locator("[data-profile-trigger]:visible").first()).toBeEnabled();
  await page.clock.runFor(10_000);
  await expect(layer(page)).toHaveCount(0);
  await page.clock.fastForward("02:00");
  await expect(layer(page)).toHaveCount(1);
  await page.clock.fastForward("24:00:00");
  await expect(layer(page)).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  test(`decorated pages pass automated accessibility checks in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript(value => {
      localStorage.setItem("rufact.preferences.v1", JSON.stringify({ version: 1, font: "original", textSize: "normal", theme: value, topic: "general" }));
    }, theme);
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [decoration, path] of [["snow", "/"], ["dragon", "/model"], ["blossom", "/support"], ["fireworks", "/profile"], ["crescent", "/plans"]] as const) {
      await mockHoliday(page, decoration);
      await page.goto(path);
      await expect(layer(page)).toHaveAttribute("data-decoration", decoration);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].target.join(" ")}`), `${decoration} on ${path}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), path).toBe(true);
    }
  });
}
