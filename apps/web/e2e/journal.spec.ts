import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { E2E_DATABASE_URL } from "../playwright.config";

const PASSPHRASE = "lantern orchid gravel monsoon";
const NOTE_CANARY = "CANARY-e2e-note-5d1c";

/** Clicks a flow or symptom chip the way a user does: on its visible label. */
function chip(page: Page, name: string) {
  return page.locator("label.chip").filter({ hasText: new RegExp(`^${name}$`) });
}

let counter = 0;
const freshEmail = () => `user${Date.now()}${counter++}@example.com`;

/**
 * Every console error and CSP violation fails the test that caused it. The one
 * exception is the browser's own log line for a 401, which the wrong-passphrase
 * steps trigger on purpose.
 */
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (/status of 401/.test(m.text())) return;
    problems.push(`${m.text()} @ ${m.location().url}`);
  });
  page.on("pageerror", (e) => problems.push(e.message));
  return problems;
}

async function signUp(page: Page, email: string, passphrase = PASSPHRASE): Promise<string> {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Passphrase", { exact: true }).fill(passphrase);
  await page.getByLabel("Confirm passphrase").fill(passphrase);
  await page.getByRole("button", { name: "Create account" }).click();

  const code = (await page.getByTestId("recovery-code").textContent({ timeout: 20_000 }))!.trim();
  expect(code).toMatch(/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);

  const continueBtn = page.getByRole("button", { name: "Continue" });
  await expect(continueBtn).toBeDisabled();
  await page.getByLabel("I've stored this code somewhere safe").check();
  await expect(continueBtn).toBeDisabled();
  await page.getByLabel("Type the first 4 characters to confirm").fill(code.slice(0, 4).toLowerCase());
  await continueBtn.click();
  await expect(page.getByRole("heading", { name: "Log a day" })).toBeVisible();
  return code;
}

/** Raw contents of every IndexedDB database on the page, as an attacker with the browser profile would see them. */
async function dumpIndexedDb(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const out: unknown[] = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name) continue;
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      for (const store of Array.from(db.objectStoreNames)) {
        const rows = await new Promise<unknown[]>((res, rej) => {
          const r = db.transaction(store).objectStore(store).getAll();
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        out.push({ name, store, rows });
      }
      db.close();
    }
    return JSON.stringify(out);
  });
}

async function dumpServerDatabase(): Promise<string> {
  const client = new pg.Client({ connectionString: E2E_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT row_to_json(u)::text AS t FROM "User" u UNION ALL SELECT row_to_json(s)::text FROM "Session" s`,
    );
    return rows.map((r) => r.t).join("\n");
  } finally {
    await client.end();
  }
}

test("sign up, log a day, reload, unlock: data persists and nothing leaks", async ({ page }) => {
  const problems = watchConsole(page);
  const email = freshEmail();
  const code = await signUp(page, email);

  // Log today
  await chip(page, "Heavy").click();
  await chip(page, "Acne").click();
  await chip(page, "Excess hair growth").click();
  await page.getByLabel("Pain (0 = none, 10 = worst)").selectOption("7");
  await page.getByLabel("Note").fill(NOTE_CANARY);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("save-status")).toContainText("Saved");

  const history = page.getByTestId("history");
  await expect(history).toContainText("Heavy flow · pain 7/10 · Acne, Excess hair growth");
  await expect(history).toContainText(NOTE_CANARY);

  // Nothing readable in the browser's storage...
  const idb = await dumpIndexedDb(page);
  expect(idb).toContain("femtech-vault-");
  for (const plaintext of [NOTE_CANARY, "excessHairGrowth", "acne", "heavy"]) expect(idb).not.toContain(plaintext);
  const local = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  for (const secret of [PASSPHRASE, code, NOTE_CANARY]) expect(local).not.toContain(secret);

  // ...or on the server.
  const server = await dumpServerDatabase();
  expect(server).toContain(email);
  for (const secret of [PASSPHRASE, code, NOTE_CANARY]) expect(server).not.toContain(secret);

  // Reload: the master key was only in memory, so the journal is locked.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Locked" })).toBeVisible();

  await page.getByLabel("Passphrase").fill("wrong passphrase entirely");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator(".error[role=alert]")).toHaveText("That passphrase doesn't unlock this account.");

  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByTestId("history")).toContainText(NOTE_CANARY);

  expect(problems).toEqual([]);
});

test("sign out and sign back in on the same device keeps the encrypted data", async ({ page }) => {
  const problems = watchConsole(page);
  const email = freshEmail();
  await signUp(page, email);

  await chip(page, "Light").click();
  await chip(page, "Cramps").click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("history")).toContainText("Light flow · Cramps");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Passphrase").fill("not the right one at all");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".error[role=alert]")).toHaveText("Email or passphrase is incorrect");

  await page.getByLabel("Passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("history")).toContainText("Light flow · Cramps");
  expect(problems).toEqual([]);
});

test("edit, delete and lock", async ({ page }) => {
  await signUp(page, freshEmail());

  await chip(page, "Medium").click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("history")).toContainText("Medium flow");

  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit entry" })).toBeVisible();
  await chip(page, "Spotting").click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("history")).toContainText("Spotting flow");
  await expect(page.getByTestId("history").locator("li")).toHaveCount(1);

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /^Delete / }).click();
  await expect(page.getByText("No entries yet.")).toBeVisible();

  await page.getByRole("button", { name: "Lock" }).click();
  await expect(page.getByRole("heading", { name: "Locked" })).toBeVisible();
});

test("a weak passphrase can't be used", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(freshEmail());
  await page.getByLabel("Passphrase", { exact: true }).fill("password1234");
  await page.getByLabel("Confirm passphrase").fill("password1234");
  await expect(page.locator("#strength-hint")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account" })).toBeDisabled();
});

test("security headers are set", async ({ request }) => {
  const res = await request.get("/login");
  const csp = res.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("connect-src 'self' http://localhost:4100");
  expect(res.headers()["referrer-policy"]).toBe("no-referrer");
  expect(res.headers()["x-powered-by"]).toBeUndefined();
});
