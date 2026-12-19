import { createPrismaClient } from "@femtech/db";
import { createApp } from "./app.ts";
import { getDummyHash } from "./auth/secrets.ts";
import { purgeExpiredShares } from "./shares/routes.ts";
import { loadConfig } from "./config.ts";

const { databaseUrl, port, app: config } = loadConfig();
const prisma = createPrismaClient(databaseUrl);
await getDummyHash(); // warm up so the first unknown-email login isn't faster than the rest

const server = createApp(prisma, config).listen(port, () => {
  console.log(`api listening on :${port}`);
});

// Expired share ciphertext is also refused on read; this deletes it from storage.
const purge = setInterval(() => {
  purgeExpiredShares(prisma).catch((e) => console.error("share purge failed", e));
}, 60 * 60 * 1000);
purge.unref();

async function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
