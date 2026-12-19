import { addDays } from "@femtech/predictor";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { E2E_DATABASE_URL } from "../playwright.config";

const PASSPHRASE = "lantern orchid gravel monsoon";

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function signUp(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(`share${Date.now()}@example.com`);
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Confirm passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Create account" }).click();
  const code = (await page.getByTestId("recovery-code").textContent({ timeout: 20_000 }))!.trim();
  await page.getByLabel("I've stored this code somewhere safe").check();
  await page.getByLabel("Type the first 4 characters to confirm").fill(code.slice(0, 4));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Log a day" })).toBeVisible();
}

async function logDay(page: Page, date: string, flow: string, symptoms: string[]) {
  await page.getByLabel("Date").fill(date);
  await page.locator("label.chip").filter({ hasText: new RegExp(`^${flow}$`) }).click();
  for (const s of symptoms) {
    const chip = page.locator("label.chip").filter({ hasText: new RegExp(`^${s}$`) });
    if (!(await chip.locator("input").isChecked())) await chip.click();
  }
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("save-status")).toContainText("Saved");
}

async function dbDump(table: string): Promise<string> {
  const client = new pg.Client({ connectionString: E2E_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query(`SELECT row_to_json(t)::text AS t FROM "${table}" t`);
    return rows.map((r) => r.t).join("\n");
  } finally {
    await client.end();
  }
}

test("share a report with a doctor: they can read it, the server can't, and turning it off works", async ({ browser }) => {
  const patientCtx = await browser.newContext();
  const patient = await patientCtx.newPage();
  await signUp(patient);

  // Two long cycles (42 and 40 days) with acne each time.
  const today = todayLocal();
  for (const offset of [-120, -78, -38]) await logDay(patient, addDays(today, offset), "Heavy", ["Acne"]);

  const insights = patient.getByTestId("insights");
  await expect(insights.getByTestId("flag-long-cycles")).toBeVisible();
  await expect(insights.getByTestId("flag-androgen-signs")).toBeVisible();

  // Build the report and create a link.
  await patient.getByRole("link", { name: "Doctor report", exact: true }).click();
  const report = patient.getByTestId("report");
  await expect(report).toContainText("Several cycles longer than 35 days");
  await expect(report).toContainText("Acne");

  await patient.getByLabel("Who is it for? (optional, only you see this)").fill("Dr Rao");
  await patient.getByLabel("Link works for").selectOption("7");
  await patient.getByRole("button", { name: "Create secure link" }).click();
  const link = await patient.getByTestId("share-link").inputValue();
  expect(link).toMatch(/\/r\/[A-Za-z0-9_-]{43}#k=[A-Za-z0-9_-]{43}$/);
  const key = link.split("#k=")[1]!;
  await expect(patient.getByTestId("share-list")).toContainText("Dr Rao");

  // The server stores neither the report, the label, nor the key.
  const grants = await dbDump("ShareGrant");
  for (const plaintext of ["Dr Rao", "Acne", "acne", "Several cycles", key]) expect(grants).not.toContain(plaintext);

  // The doctor: a separate browser with no account.
  const doctorCtx = await browser.newContext();
  const doctor = await doctorCtx.newPage();
  const sent: string[] = [];
  doctor.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""} ${JSON.stringify(r.headers())}`));
  await doctor.goto(link);
  await expect(doctor.getByTestId("report")).toContainText("Several cycles longer than 35 days");
  await expect(doctor.getByTestId("report")).toContainText("Acne");
  await expect(doctor.getByText("Shared with you privately")).toBeVisible();
  // The key from the fragment never left the doctor's browser.
  expect(sent.length).toBeGreaterThan(0);
  for (const s of sent) expect(s).not.toContain(key);

  // The patient sees the view.
  await patient.getByRole("link", { name: "Journal", exact: true }).click();
  await patient.getByRole("link", { name: "Doctor report", exact: true }).click();
  await expect(patient.getByTestId("share-row").first()).toContainText("1 view");
  await patient.getByRole("button", { name: "Views" }).click();
  await expect(patient.getByTestId("access-log")).toContainText("Viewer 1");

  // Turning it off stops the doctor's link.
  patient.once("dialog", (d) => d.accept());
  await patient.getByRole("button", { name: "Turn off" }).click();
  await expect(patient.getByTestId("share-row").first()).toContainText("Turned off");
  await doctor.reload();
  await expect(doctor.getByTestId("share-error")).toContainText("This link was turned off");

  await patientCtx.close();
  await doctorCtx.close();
});

test("a damaged or incomplete link fails safely", async ({ browser }) => {
  const patientCtx = await browser.newContext();
  const patient = await patientCtx.newPage();
  await signUp(patient);
  await logDay(patient, addDays(todayLocal(), -10), "Medium", []);
  await patient.getByRole("link", { name: "Doctor report", exact: true }).click();
  await patient.getByRole("button", { name: "Create secure link" }).click();
  const link = await patient.getByTestId("share-link").inputValue();

  const doctor = await (await browser.newContext()).newPage();
  const [base, key] = link.split("#k=");
  const wrongKey = (key!.startsWith("A") ? "B" : "A") + key!.slice(1);

  await doctor.goto(`${base}#k=${wrongKey}`);
  await expect(doctor.getByTestId("share-error")).toContainText("This link is damaged");

  await doctor.goto(base!);
  await expect(doctor.getByTestId("share-error")).toContainText("This link is incomplete");

  await patientCtx.close();
});
