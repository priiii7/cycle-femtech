import { expect, test, type Page } from "@playwright/test";

const PASSPHRASE = "lantern orchid gravel monsoon";
let counter = 0;

async function signUp(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(`ask${Date.now()}${counter++}@example.com`);
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Confirm passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Create account" }).click();
  const code = (await page.getByTestId("recovery-code").textContent({ timeout: 20_000 }))!.trim();
  await page.getByLabel("I've stored this code somewhere safe").check();
  await page.getByLabel("Type the first 4 characters to confirm").fill(code.slice(0, 4));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Log a day" })).toBeVisible();
}

/** Every request that carries the question text anywhere. Must stay empty. */
function watchForLeaks(page: Page, needle: string): string[] {
  const leaks: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(encodeURIComponent(needle)) || (r.postData() ?? "").includes(needle)) leaks.push(r.url());
  });
  return leaks;
}

test("without a model: sourced passages, safety stops, and nothing leaves the device", async ({ page }) => {
  await signUp(page);
  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ask", exact: true })).toBeVisible();
  // Headless Chromium has no WebGPU.
  await expect(page.getByTestId("model-status")).toHaveAttribute("data-state", "unsupported");

  const q = "what helps with period pain CANARY-ask-7f3";
  const leaks = watchForLeaks(page, "CANARY-ask-7f3");
  await page.getByLabel("Ask", { exact: true }).fill(q);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const a1 = page.getByTestId("answer").last();
  await expect(a1).toHaveAttribute("data-mode", "passages");
  await expect(a1).toContainText("heat pad");
  await expect(a1.getByRole("link", { name: "Period pain" })).toHaveAttribute("href", "/learn#pain");
  await expect(a1).toContainText("NHS: Period pain");

  await page.getByLabel("Ask", { exact: true }).fill("I'm soaking through a pad every hour and feel dizzy");
  await page.keyboard.press("Enter");
  const a2 = page.getByTestId("answer").last();
  await expect(a2).toHaveAttribute("data-mode", "stop");
  await expect(a2).toContainText("112");

  await page.getByLabel("Ask", { exact: true }).fill("recommend a phone under 20000");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("answer").last()).toHaveAttribute("data-mode", "noSource");

  await page.getByLabel("Ask", { exact: true }).fill("do I have PCOS?");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("answer-note").last()).toContainText("only a doctor can");

  expect(leaks).toEqual([]);
});

test("with the model: cited answers stream in, and a rule-breaking answer is replaced", async ({ page }) => {
  await page.addInitScript(() => {
    window.__CYCLE_FAKE_MODEL__ = { reply: "Cycles of about 24 to 38 days are usually treated as normal [1]. Yours look longer, which is worth mentioning to a doctor." };
  });
  await signUp(page);
  // A full page load would lock the vault, so navigate inside the app.
  await page.getByRole("link", { name: "Ask", exact: true }).click();
  const status = page.getByTestId("model-status");
  await expect(status).toHaveAttribute("data-state", "off");
  await page.locator("label.chip").filter({ hasText: /Light: quicker/ }).click();
  await page.getByRole("button", { name: "Download and turn on" }).click();
  await expect(status).toHaveAttribute("data-state", "ready");
  await expect(status).toContainText("AI is on");

  await page.getByRole("button", { name: "What is PCOS?" }).click();
  const a1 = page.getByTestId("answer").last();
  await expect(a1).toHaveAttribute("data-phase", "done");
  await expect(a1).toHaveAttribute("data-mode", "model");
  await expect(a1.locator("sup.cite")).toHaveText("1");
  await expect(a1).toContainText("worth mentioning to a doctor");

  // The same model now claims a diagnosis: the check catches it and shows passages.
  await page.evaluate(() => {
    window.__CYCLE_FAKE_MODEL__ = { reply: "Based on your logs, you have PCOS [1]." };
  });
  await page.getByLabel("Ask", { exact: true }).fill("what is pcos");
  await page.keyboard.press("Enter");
  const a2 = page.getByTestId("answer").last();
  await expect(a2).toHaveAttribute("data-mode", "passages");
  await expect(a2).toContainText("didn't pass the safety checks");
  await expect(a2).not.toContainText("Based on your logs");

  // Turning it off forgets the choice.
  await page.getByRole("button", { name: "Turn off and remove" }).click();
  await expect(status).toHaveAttribute("data-state", "off");
});

test("Hindi: the page and the answers switch language", async ({ page }) => {
  await signUp(page);
  await page.getByTestId("language-switch").click();
  await page.getByRole("link", { name: "पूछें", exact: true }).click();
  await page.getByRole("button", { name: "PCOS क्या है?" }).click();
  const a = page.getByTestId("answer").last();
  await expect(a).toHaveAttribute("data-mode", "passages");
  await expect(a).toContainText("PCOS: बुनियादी जानकारी");
  await page.getByTestId("language-switch").click();
});
