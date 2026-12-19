import { expect, test, type Browser, type Page } from "@playwright/test";

const PASSPHRASE = "lantern orchid gravel monsoon";

function chip(page: Page, name: string) {
  return page.locator("label.chip").filter({ hasText: new RegExp(`^${name}$`) });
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

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("sync-status")).toBeVisible();
}

/** Waits until this device has finished a sync that started after `since`, with nothing left to push. */
async function waitForSync(page: Page, since: number) {
  const el = page.getByTestId("sync-status");
  await expect
    .poll(
      async () =>
        Number(await el.getAttribute("data-synced-at")) > since &&
        (await el.getAttribute("data-pending")) === "0" &&
        (await el.getAttribute("data-state")) === "idle",
      { timeout: 15_000 },
    )
    .toBe(true);
}

/** A second device: a separate browser context has its own IndexedDB and localStorage. */
async function newDevice(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

test("entries made on one device appear on another, including edits made while offline", async ({ browser }) => {
  const email = `sync${Date.now()}@example.com`;
  const phone = await newDevice(browser);
  const laptop = await newDevice(browser);

  // Phone: sign up and log today.
  await signUp(phone.page, email);
  await chip(phone.page, "Heavy").click();
  await chip(phone.page, "Acne").click();
  const savedAt = Date.now();
  await phone.page.getByRole("button", { name: "Save" }).click();
  await waitForSync(phone.page, savedAt);

  // Laptop: sign in. Its local store is empty, so everything comes from sync.
  await signIn(laptop.page, email);
  await expect(laptop.page.getByTestId("history")).toContainText("Heavy flow · Acne", { timeout: 15_000 });

  // Phone goes offline and edits the entry.
  await phone.context.setOffline(true);
  await phone.page.getByRole("button", { name: "Edit" }).click();
  await chip(phone.page, "Cramps").click();
  await phone.page.getByLabel("Note").fill("rest day");
  await phone.page.getByRole("button", { name: "Save" }).click();
  await expect(phone.page.getByTestId("sync-status")).toHaveText(/Offline.*1 change waiting/, { timeout: 15_000 });

  // Back online: the change syncs by itself.
  const onlineAt = Date.now();
  await phone.context.setOffline(false);
  await waitForSync(phone.page, onlineAt);
  await expect(phone.page.getByTestId("sync-status")).toHaveText(/Synced/);

  // Laptop picks it up the next time it syncs (unlocking triggers one).
  await laptop.page.getByRole("button", { name: "Lock" }).click();
  await laptop.page.getByLabel("Passphrase").fill(PASSPHRASE);
  await laptop.page.getByRole("button", { name: "Unlock" }).click();
  await expect(laptop.page.getByTestId("history")).toContainText("Heavy flow · Acne, Cramps", { timeout: 15_000 });
  await expect(laptop.page.getByTestId("history")).toContainText("rest day");

  await phone.context.close();
  await laptop.context.close();
});
