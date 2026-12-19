import { resetTestDatabase } from "@femtech/db";
import { E2E_DATABASE_URL } from "../playwright.config";

export default async function globalSetup() {
  await resetTestDatabase(E2E_DATABASE_URL);
}
