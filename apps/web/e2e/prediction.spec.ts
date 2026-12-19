import { addDays, predictNextPeriod } from "@femtech/predictor";
import type { DayLog } from "@femtech/schemas";
import { expect, test, type Page } from "@playwright/test";

const PASSPHRASE = "lantern orchid gravel monsoon";

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function signUp(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(`predict${Date.now()}@example.com`);
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Confirm passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Create account" }).click();
  const code = (await page.getByTestId("recovery-code").textContent({ timeout: 20_000 }))!.trim();
  await page.getByLabel("I've stored this code somewhere safe").check();
  await page.getByLabel("Type the first 4 characters to confirm").fill(code.slice(0, 4));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Log a day" })).toBeVisible();
}

async function logPeriodStart(page: Page, date: string) {
  await page.getByLabel("Date").fill(date);
  await page.locator("label.chip").filter({ hasText: /^Heavy$/ }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("save-status")).toContainText("Saved");
}

test("predicts the next period from logged cycles, matching the predictor run directly", async ({ page }) => {
  await signUp(page);
  await expect(page.getByTestId("prediction")).toContainText("Log the first day of your period");

  const today = todayLocal();
  const starts = [addDays(today, -88), addDays(today, -59), addDays(today, -28)];
  for (const s of starts) await logPeriodStart(page, s);

  const logs: DayLog[] = starts.map((date) => ({ date, flow: "heavy", symptoms: [] }));
  const expected = predictNextPeriod(logs, today);
  if (expected.status !== "ok") throw new Error("expected a prediction");

  await expect(page.getByTestId("prediction-likely")).toHaveAttribute("data-date", expected.likely);
  await expect(page.getByTestId("prediction-basis")).toContainText("Based on your 2 logged cycles (typically");
  await expect(page.getByTestId("prediction-range")).toContainText("80% chance it starts between");
});
