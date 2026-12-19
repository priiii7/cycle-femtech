import {
  derivePassphraseKeys,
  encryptRecord,
  fromBase64,
  rewrapForNewPassphrase,
  unlockWithPassphrase,
  decryptRecord,
} from "@femtech/crypto";
import type { PrismaClient } from "@femtech/db";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerUser, setupTestApp, truncateAll } from "./helpers.ts";

let prisma: PrismaClient;
let app: Express;
beforeAll(async () => {
  ({ prisma, app } = await setupTestApp());
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
});

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

async function authKeyFor(passphrase: string, envelope: { salt: string; kdf: never }) {
  return (await derivePassphraseKeys(passphrase, fromBase64(envelope.salt), envelope.kdf)).authKey;
}

async function loginAs(email: string, passphrase: string) {
  const pre = await request(app).post("/auth/prelogin").send({ email });
  const { authKey } = await derivePassphraseKeys(passphrase, fromBase64(pre.body.salt), pre.body.kdf);
  return request(app).post("/auth/login").send({ email, authKey });
}

describe("change passphrase", () => {
  it("switches login to the new passphrase, keeps data readable and signs out other devices", async () => {
    const user = await registerUser(app);
    const ctx = { userId: user.userId, recordId: "r1", version: 1, kind: 1 };
    const box = await encryptRecord(user.masterKey, ctx, { flow: "light" });
    const otherDevice = (await loginAs(user.email, user.passphrase)).body.token;

    const currentAuthKey = await authKeyFor(user.passphrase, user.envelope as never);
    const next = await rewrapForNewPassphrase(user.envelope, { passphrase: user.passphrase }, "brand new passphrase here");
    const res = await request(app)
      .put("/account/passphrase")
      .set(auth(user.token))
      .send({ currentAuthKey, newAuthKey: next.authKey, envelope: next.envelope });
    expect(res.status).toBe(204);

    expect((await loginAs(user.email, user.passphrase)).status).toBe(401);
    const fresh = await loginAs(user.email, "brand new passphrase here");
    expect(fresh.status).toBe(200);
    const masterKey = await unlockWithPassphrase("brand new passphrase here", fresh.body.envelope);
    expect(await decryptRecord(masterKey, ctx, box)).toEqual({ flow: "light" });

    expect((await request(app).get("/auth/me").set(auth(user.token))).status).toBe(200); // this device stays
    expect((await request(app).get("/auth/me").set(auth(otherDevice))).status).toBe(401); // others signed out
  });

  it("refuses without the correct current passphrase", async () => {
    const user = await registerUser(app);
    const next = await rewrapForNewPassphrase(user.envelope, { passphrase: user.passphrase }, "brand new passphrase here");
    const res = await request(app)
      .put("/account/passphrase")
      .set(auth(user.token))
      .send({ currentAuthKey: "0".repeat(64), newAuthKey: next.authKey, envelope: next.envelope });
    expect(res.status).toBe(401);
  });

  it("refuses an envelope that changes the recovery copy of the key", async () => {
    const user = await registerUser(app);
    const other = await registerUser(app);
    const currentAuthKey = await authKeyFor(user.passphrase, user.envelope as never);
    const next = await rewrapForNewPassphrase(user.envelope, { passphrase: user.passphrase }, "brand new passphrase here");
    const res = await request(app)
      .put("/account/passphrase")
      .set(auth(user.token))
      .send({ currentAuthKey, newAuthKey: next.authKey, envelope: { ...next.envelope, wrappedByRecovery: other.envelope.wrappedByRecovery } });
    expect(res.status).toBe(400);
  });
});

describe("delete account", () => {
  it("deletes the user and everything they stored", async () => {
    const user = await registerUser(app);
    await request(app)
      .post("/sync/push")
      .set(auth(user.token))
      .send({
        records: [
          {
            id: crypto.randomUUID(), kind: 1, version: 1, baseVersion: 0, deleted: false,
            box: { v: 1, nonce: "AAAAAAAAAAAAAAAA", ct: Buffer.from("ciphertext-placeholder-x").toString("base64") },
            clientUpdatedAt: new Date().toISOString(),
          },
        ],
      });
    const authKey = await authKeyFor(user.passphrase, user.envelope as never);
    expect((await request(app).delete("/account").set(auth(user.token)).send({ authKey })).status).toBe(204);

    expect(await prisma.user.count({ where: { id: user.userId } })).toBe(0);
    expect(await prisma.record.count({ where: { userId: user.userId } })).toBe(0);
    expect(await prisma.session.count({ where: { userId: user.userId } })).toBe(0);
    expect((await request(app).get("/auth/me").set(auth(user.token))).status).toBe(401);
    expect((await loginAs(user.email, user.passphrase)).status).toBe(401);
  });

  it("refuses with a wrong passphrase, and leaves other users alone", async () => {
    const user = await registerUser(app);
    const bystander = await registerUser(app);
    expect((await request(app).delete("/account").set(auth(user.token)).send({ authKey: "0".repeat(64) })).status).toBe(401);
    const authKey = await authKeyFor(user.passphrase, user.envelope as never);
    await request(app).delete("/account").set(auth(user.token)).send({ authKey });
    expect(await prisma.user.count({ where: { id: bystander.userId } })).toBe(1);
  });
});
