import { expect, test, type Locator, type Page } from "@playwright/test";

const text = "Toshkent poytaxt";
const gear = (page: Page) => page.locator("[data-profile-trigger]:visible").first();
const submit = (page: Page) => page.locator(".analyzer-submit");

/** Opens the check page with a text in the field. No file of the site arrives afterwards, so the gear opens the small window. */
async function typeText(page: Page, checks: string[]) {
  let broken = false;
  await page.route("**/_next/**", route => broken ? route.abort() : route.fallback());
  await page.route("**/api/analyze", route => { checks.push(route.request().url()); return route.abort(); });
  await page.goto("/");
  await expect(gear(page)).toBeEnabled();
  await page.locator("#analysis-text").fill(text);
  return () => { broken = true; };
}

/** Moves the check button to where the window leaves it uncovered and gives that point. */
async function buttonBeside(page: Page, card: Locator) {
  await submit(page).evaluate(button => scrollTo({ top: button.getBoundingClientRect().top + scrollY - 40, behavior: "instant" }));
  const [button, covered] = [(await submit(page).boundingBox())!, (await card.boundingBox())!];
  const point = { x: button.x + button.width / 2, y: button.y + button.height / 2 };
  expect(point.y).toBeGreaterThan(0);
  expect(point.y).toBeLessThan(covered.y);
  return point;
}

for (const kind of ["settings", "feedback"] as const) {
  test(`${kind}: a tap beside the window closes it and presses nothing under it`, async ({ page, hasTouch }) => {
    const checks: string[] = [];
    const loseFiles = await typeText(page, checks);
    if (kind === "settings") {
      loseFiles();
      await gear(page).click();
    } else await page.locator(".site-footer").getByRole("button").click();
    const window = kind === "settings" ? page.getByTestId("profile-lost") : page.locator('dialog[aria-labelledby="feedback-title"]');
    await expect(window).toBeVisible();
    const point = await buttonBeside(page, window.locator("section"));
    if (hasTouch) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
    await expect(window).toBeHidden();
    if (kind === "settings") await expect(gear(page)).toBeFocused();
    // A check that had begun by mistake would show within this time.
    await page.waitForTimeout(500);
    expect(checks).toEqual([]);
    await expect(page.locator("#analyzer")).toHaveAttribute("aria-busy", "false");
    await expect(page.locator("#analysis-text")).toHaveValue(text);
  });
}

test("a drag that begins in the feedback window and ends beside it keeps the window and the message", async ({ page, hasTouch }) => {
  test.skip(hasTouch, "Text is selected with a mouse here");
  await typeText(page, []);
  await page.locator(".site-footer").getByRole("button").click();
  const message = page.locator("#feedback-message");
  await message.fill("Tugma ishlamadi, iltimos tekshirib ko‘ring");
  const box = (await message.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(5, box.y + 20, { steps: 8 });
  await page.mouse.up();
  await expect(message).toBeVisible();
  await expect(message).toHaveValue("Tugma ishlamadi, iltimos tekshirib ko‘ring");
});
