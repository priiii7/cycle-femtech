/**
 * Scripted product walkthrough, recorded to video. Skipped in normal test runs.
 *   DEMO=1 npx playwright test demo   (then demo/make-demo.sh joins the clips)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { addDays } from "@femtech/predictor";
import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.DEMO, "set DEMO=1 to record the walkthrough");
test.setTimeout(240_000);

const OUT = "demo/raw";
const SIZE = { width: 1280, height: 800 };
const PASSPHRASE = "lantern orchid gravel monsoon";

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** On-screen caption, since the video has no voice-over. */
async function caption(page: Page, text: string, hold = 2200) {
  await page.evaluate((t) => {
    let el = document.getElementById("demo-caption");
    if (!el) {
      el = document.createElement("div");
      el.id = "demo-caption";
      Object.assign(el.style, {
        position: "fixed", left: "50%", bottom: "28px", transform: "translateX(-50%)", zIndex: "9999",
        background: "rgba(25,20,22,0.92)", color: "#fff", padding: "12px 20px", borderRadius: "10px",
        font: "600 18px system-ui, sans-serif", maxWidth: "80%", textAlign: "center", boxShadow: "0 6px 24px rgba(0,0,0,.25)",
      });
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
  await page.waitForTimeout(hold);
}

const chip = (page: Page, name: string) => page.locator("label.chip").filter({ hasText: new RegExp(`^${name}$`) });

test("product walkthrough", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const t0 = Date.now();
  const marks: Record<string, number> = {};
  const mark = (k: string) => (marks[k] = (Date.now() - t0) / 1000);

  const patientCtx = await browser.newContext({ viewport: SIZE, recordVideo: { dir: `${OUT}/patient`, size: SIZE } });
  const page = await patientCtx.newPage();

  await page.goto("/signup");
  await caption(page, "Cycle: a period tracker where the server can't read your data", 3000);
  await page.getByLabel("Email").pressSequentially("priya@example.com", { delay: 35 });
  await page.getByLabel("Passphrase", { exact: true }).pressSequentially(PASSPHRASE, { delay: 25 });
  await page.getByLabel("Confirm passphrase").fill(PASSPHRASE);
  await caption(page, "Keys are derived on the device (Argon2id). The passphrase never leaves it.");
  await page.getByRole("button", { name: "Create account" }).click();
  const code = (await page.getByTestId("recovery-code").textContent({ timeout: 20_000 }))!.trim();
  await caption(page, "A recovery code is shown once: the only way back in if the passphrase is lost", 2800);
  await page.getByLabel("I've stored this code somewhere safe").check();
  await page.getByLabel("Type the first 4 characters to confirm").pressSequentially(code.slice(0, 4), { delay: 80 });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Log a day" })).toBeVisible();

  await caption(page, "Logging seven months of cycles (sped up)", 1500);
  const today = todayLocal();
  const plan: [number, string[], number][] = [
    [-230, ["Cramps"], 6], [-198, ["Acne"], 5], [-157, ["Acne", "Cramps"], 8], [-119, ["Excess hair growth"], 4],
    [-78, ["Acne"], 7], [-48, ["Cramps"], 5], [-6, ["Acne", "Bloating"], 6],
  ];
  for (const [off, syms, pain] of plan) {
    await page.getByLabel("Date").fill(addDays(today, off));
    await chip(page, "Heavy").click();
    for (const s of syms) await chip(page, s).click();
    await page.getByLabel("Pain (0 = none, 10 = worst)").selectOption(String(pain));
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByTestId("save-status").waitFor();
  }
  await page.getByLabel("Date").fill(today);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await caption(page, "Each entry is encrypted (AES-256-GCM) before it's stored or synced", 2600);

  await page.getByTestId("prediction").scrollIntoViewIfNeeded();
  await caption(page, "On-device Bayesian prediction with an honest 80% range", 3000);
  await page.getByTestId("insights").scrollIntoViewIfNeeded();
  await caption(page, "Patterns worth mentioning to a doctor, based on published guidelines", 2200);
  await page.getByTestId("flag-long-cycles").locator("summary").click();
  await caption(page, "Each flag shows its evidence and source, and never diagnoses", 3000);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await page.getByTestId("language-switch").click();
  await caption(page, "Full Hindi interface", 2600);
  await page.getByTestId("language-switch").click();

  await page.getByRole("link", { name: "Doctor report", exact: true }).click();
  await caption(page, "A one-page doctor report, built on the device", 2400);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(1500);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(1200);
  await page.getByTestId("share-panel").scrollIntoViewIfNeeded();
  await page.getByLabel("Who is it for? (optional, only you see this)").pressSequentially("Dr Rao", { delay: 60 });
  await page.getByRole("button", { name: "Create secure link" }).click();
  const link = await page.getByTestId("share-link").inputValue();
  await caption(page, "The report is encrypted with a one-time key that lives only in the link's #fragment", 3200);
  mark("patientPause");

  // The doctor: separate browser, no account.
  const doctorCtx = await browser.newContext({ viewport: SIZE, recordVideo: { dir: `${OUT}/doctor`, size: SIZE } });
  const doctor = await doctorCtx.newPage();
  await doctor.goto(link);
  await doctor.getByTestId("report").waitFor();
  await caption(doctor, "The doctor opens the link: no account, decrypted in their browser", 3000);
  await doctor.mouse.wheel(0, 600);
  await caption(doctor, "The server only ever handled ciphertext; the key never reached it", 3000);
  await doctorCtx.close();

  mark("patientResume");
  await page.getByRole("link", { name: "Journal", exact: true }).click();
  await page.getByRole("link", { name: "Doctor report", exact: true }).click();
  await page.getByTestId("share-panel").scrollIntoViewIfNeeded();
  await caption(page, "The patient sees each view, and can turn the link off at any time", 3000);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Turn off" }).click();
  await caption(page, "Turned off: the stored ciphertext is deleted immediately", 2600);
  await caption(page, "Next.js · Express · PostgreSQL · Prisma · WebCrypto · 176 automated tests", 3200);
  mark("end");
  await patientCtx.close();

  writeFileSync(`${OUT}/marks.json`, JSON.stringify(marks, null, 2));
});
