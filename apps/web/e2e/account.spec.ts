import { addDays } from "@femtech/predictor";
import { expect, test, type Page } from "@playwright/test";

const PASSPHRASE = "lantern orchid gravel monsoon";
const NEW_PASSPHRASE = "copper tamarind lighthouse drizzle";

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function signUp(page: Page, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Confirm passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Create account" }).click();
  const code = (await page.getByTestId("recovery-code").textContent({ timeout: 20_000 }))!.trim();
  await page.getByLabel("I've stored this code somewhere safe").check();
  await page.getByLabel("Type the first 4 characters to confirm").fill(code.slice(0, 4));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Log a day" })).toBeVisible();
}

async function signIn(page: Page, email: string, passphrase: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Passphrase").fill(passphrase);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("switches the whole app to Hindi and remembers the choice", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("language-switch").click();
  await expect(page.getByRole("heading", { name: "साइन इन करें" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");

  await page.reload();
  await expect(page.getByRole("heading", { name: "साइन इन करें" })).toBeVisible();
  await page.getByTestId("language-switch").click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  // In the journal: form, chips and saved entries all switch.
  await signUp(page, `hindi${Date.now()}@example.com`);
  await page.locator("label.chip").filter({ hasText: /^Heavy$/ }).click();
  await page.locator("label.chip").filter({ hasText: /^Acne$/ }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByTestId("language-switch").click();
  await expect(page.getByRole("heading", { name: "एंट्री बदलें" })).toBeVisible();
  await expect(page.locator("label.chip").filter({ hasText: /^मुँहासे$/ })).toBeVisible();
  await expect(page.getByTestId("history")).toContainText("फ़्लो: ज़्यादा");
  await expect(page.getByTestId("history")).toContainText("मुँहासे");

  // The doctor report stays in English for the doctor, with a note saying so.
  await page.getByRole("link", { name: "डॉक्टर रिपोर्ट", exact: true }).click();
  await expect(page.getByText("रिपोर्ट अंग्रेज़ी में है")).toBeVisible();
  await expect(page.getByTestId("report")).toContainText("Cycle summary for a doctor's visit");
  await page.getByTestId("language-switch").click();
});

test("change passphrase: the old one stops working and the data is still there", async ({ page }) => {
  const email = `change${Date.now()}@example.com`;
  await signUp(page, email);
  await page.getByLabel("Date").fill(addDays(todayLocal(), -3));
  await page.locator("label.chip").filter({ hasText: /^Medium$/ }).click();
  await page.getByRole("button", { name: "Save" }).click();

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Current passphrase").fill(PASSPHRASE);
  await page.getByLabel("New passphrase", { exact: true }).fill(NEW_PASSPHRASE);
  await page.getByLabel("Confirm new passphrase").fill(NEW_PASSPHRASE);
  await page.getByRole("button", { name: "Change passphrase" }).click();
  await expect(page.getByTestId("change-result")).toContainText("Passphrase changed");

  await page.getByRole("link", { name: "Journal", exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();

  await signIn(page, email, PASSPHRASE);
  await expect(page.locator(".error[role=alert]")).toHaveText("Email or passphrase is incorrect");
  await signIn(page, email, NEW_PASSPHRASE);
  await expect(page.getByTestId("history")).toContainText("Medium flow");
});

test("delete account removes it from the server and this device", async ({ page }) => {
  const email = `delete${Date.now()}@example.com`;
  await signUp(page, email);
  await page.locator("label.chip").filter({ hasText: /^Light$/ }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("save-status")).toContainText("Saved");
  const before = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(before.some((n) => n?.startsWith("femtech-vault-"))).toBe(true);

  await page.getByRole("link", { name: "Settings" }).click();
  const deleteBtn = page.getByRole("button", { name: "Delete my account" });
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await expect(deleteBtn).toBeDisabled();
  await page.locator("#delete-passphrase").fill(PASSPHRASE);
  await deleteBtn.click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  const after = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(after.some((n) => n?.startsWith("femtech-vault-"))).toBe(false);
  await signIn(page, email, PASSPHRASE);
  await expect(page.locator(".error[role=alert]")).toHaveText("Email or passphrase is incorrect");
});

test("explainers are public, sourced, and available in Hindi", async ({ page }) => {
  await page.goto("/learn");
  await expect(page.getByTestId("explainer-pcos")).toContainText("Only a doctor can diagnose PCOS");
  await expect(page.getByTestId("explainer-pcos").getByRole("link", { name: /Bharali/ })).toBeVisible();
  await page.getByTestId("language-switch").click();
  await expect(page.getByTestId("explainer-pcos")).toContainText("PCOS का निदान सिर्फ़ डॉक्टर कर सकते हैं");
  await page.getByTestId("language-switch").click();
});
