import { describe, expect, it } from "vitest";
import {
  createAccountKeys,
  decryptRecord,
  DecryptionError,
  DEFAULT_KDF_PARAMS,
  derivePassphraseKeys,
  encryptRecord,
  fromBase64,
  parseRecoveryCode,
  rewrapForNewPassphrase,
  unlockWithPassphrase,
  unlockWithRecoveryCode,
  type KdfParams,
  type RecordContext,
} from "../src/index.ts";
import { fromBase32, toBase32, utf8 } from "../src/encoding.ts";

// Cheap parameters keep the suite fast. One test below runs the real defaults.
const FAST: KdfParams = { algorithm: "argon2id", memoryKiB: 1024, iterations: 1, parallelism: 1 };
const PASS = "correct horse battery staple";

const ctx: RecordContext = { userId: "user-1", recordId: "rec-1", version: 1, kind: 7 };
const dayLog = { date: "2026-12-02", flow: "medium", symptoms: ["cramps", "acne"], pain: 6 };

describe("account keys", () => {
  it("unlocks the same master key with the passphrase", async () => {
    const acct = await createAccountKeys(PASS, FAST);
    const box = await encryptRecord(acct.masterKey, ctx, dayLog);
    const unlocked = await unlockWithPassphrase(PASS, acct.envelope);
    expect(await decryptRecord(unlocked, ctx, box)).toEqual(dayLog);
  });

  it("unlocks the same master key with the recovery code", async () => {
    const acct = await createAccountKeys(PASS, FAST);
    const box = await encryptRecord(acct.masterKey, ctx, dayLog);
    const unlocked = await unlockWithRecoveryCode(acct.recoveryCode, acct.envelope);
    expect(await decryptRecord(unlocked, ctx, box)).toEqual(dayLog);
  });

  it("accepts a recovery code typed in lowercase without dashes", async () => {
    const acct = await createAccountKeys(PASS, FAST);
    const sloppy = acct.recoveryCode.replace(/-/g, "").toLowerCase();
    await expect(unlockWithRecoveryCode(sloppy, acct.envelope)).resolves.toBeDefined();
  });

  it("rejects a wrong passphrase", async () => {
    const acct = await createAccountKeys(PASS, FAST);
    await expect(unlockWithPassphrase("wrong passphrase", acct.envelope)).rejects.toThrow("Wrong passphrase");
  });

  it("rejects a wrong recovery code", async () => {
    const acct = await createAccountKeys(PASS, FAST);
    const other = await createAccountKeys(PASS, FAST);
    await expect(unlockWithRecoveryCode(other.recoveryCode, acct.envelope)).rejects.toThrow("Wrong recovery code");
  });

  it("rejects an empty passphrase", async () => {
    await expect(createAccountKeys("", FAST)).rejects.toThrow();
  });

  it("derives the same auth key from the same passphrase and salt, and a different one otherwise", async () => {
    const acct = await createAccountKeys(PASS, FAST);
    const salt = fromBase64(acct.envelope.salt);
    const again = await derivePassphraseKeys(PASS, salt, FAST);
    const wrong = await derivePassphraseKeys(PASS + "!", salt, FAST);
    expect(again.authKey).toBe(acct.authKey);
    expect(wrong.authKey).not.toBe(acct.authKey);
    expect(acct.authKey).toMatch(/^[0-9a-f]{64}$/);
  });

  it("treats Unicode-equivalent passphrases as the same (NFKC)", async () => {
    const composed = "café passphrase";
    const decomposed = "café passphrase";
    const acct = await createAccountKeys(composed, FAST);
    await expect(unlockWithPassphrase(decomposed, acct.envelope)).resolves.toBeDefined();
  });

  it("produces a fresh salt and recovery code for every account", async () => {
    const a = await createAccountKeys(PASS, FAST);
    const b = await createAccountKeys(PASS, FAST);
    expect(a.envelope.salt).not.toBe(b.envelope.salt);
    expect(a.recoveryCode).not.toBe(b.recoveryCode);
    expect(a.authKey).not.toBe(b.authKey);
  });

  it("works with the real default KDF parameters", async () => {
    const acct = await createAccountKeys(PASS, DEFAULT_KDF_PARAMS);
    expect(acct.envelope.kdf.memoryKiB).toBe(64 * 1024);
    await expect(unlockWithPassphrase(PASS, acct.envelope)).resolves.toBeDefined();
  }, 30_000);
});

describe("changing passphrase", () => {
  it("keeps old records readable after a passphrase change", async () => {
    const acct = await createAccountKeys(PASS, FAST);
    const box = await encryptRecord(acct.masterKey, ctx, dayLog);

    const changed = await rewrapForNewPassphrase(acct.envelope, { passphrase: PASS }, "new passphrase 2026");
    await expect(unlockWithPassphrase(PASS, changed.envelope)).rejects.toThrow("Wrong passphrase");
    const unlocked = await unlockWithPassphrase("new passphrase 2026", changed.envelope);
    expect(await decryptRecord(unlocked, ctx, box)).toEqual(dayLog);
    expect(changed.authKey).not.toBe(acct.authKey);
  });

  it("resets the passphrase from the recovery code, and the recovery code still works afterwards", async () => {
    const acct = await createAccountKeys(PASS, FAST);
    const box = await encryptRecord(acct.masterKey, ctx, dayLog);

    const reset = await rewrapForNewPassphrase(acct.envelope, { recoveryCode: acct.recoveryCode }, "after reset");
    const viaPass = await unlockWithPassphrase("after reset", reset.envelope);
    const viaCode = await unlockWithRecoveryCode(acct.recoveryCode, reset.envelope);
    expect(await decryptRecord(viaPass, ctx, box)).toEqual(dayLog);
    expect(await decryptRecord(viaCode, ctx, box)).toEqual(dayLog);
  });

  it("refuses to rewrap with the wrong old passphrase", async () => {
    const acct = await createAccountKeys(PASS, FAST);
    await expect(
      rewrapForNewPassphrase(acct.envelope, { passphrase: "nope" }, "new one"),
    ).rejects.toThrow("Wrong passphrase");
  });
});

describe("record encryption", () => {
  it("round-trips a record", async () => {
    const { masterKey } = await createAccountKeys(PASS, FAST);
    const box = await encryptRecord(masterKey, ctx, dayLog);
    expect(await decryptRecord(masterKey, ctx, box)).toEqual(dayLog);
  });

  it("uses a new nonce every time, so identical records encrypt differently", async () => {
    const { masterKey } = await createAccountKeys(PASS, FAST);
    const a = await encryptRecord(masterKey, ctx, dayLog);
    const b = await encryptRecord(masterKey, ctx, dayLog);
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.ct).not.toBe(b.ct);
  });

  it.each([
    ["another user", { userId: "user-2" }],
    ["another record ID", { recordId: "rec-2" }],
    ["an older version (replay)", { version: 0 }],
    ["a different kind", { kind: 8 }],
  ])("fails if the server presents it as %s", async (_label, change) => {
    const { masterKey } = await createAccountKeys(PASS, FAST);
    const box = await encryptRecord(masterKey, ctx, dayLog);
    await expect(decryptRecord(masterKey, { ...ctx, ...change }, box)).rejects.toBeInstanceOf(DecryptionError);
  });

  it("fails if a single ciphertext bit is flipped", async () => {
    const { masterKey } = await createAccountKeys(PASS, FAST);
    const box = await encryptRecord(masterKey, ctx, dayLog);
    const bytes = fromBase64(box.ct);
    bytes[0] = bytes[0]! ^ 1;
    const { toBase64 } = await import("../src/encoding.ts");
    await expect(decryptRecord(masterKey, ctx, { ...box, ct: toBase64(bytes) })).rejects.toBeInstanceOf(
      DecryptionError,
    );
  });

  it("fails under another user's master key", async () => {
    const a = await createAccountKeys(PASS, FAST);
    const b = await createAccountKeys(PASS, FAST);
    const box = await encryptRecord(a.masterKey, ctx, dayLog);
    await expect(decryptRecord(b.masterKey, ctx, box)).rejects.toBeInstanceOf(DecryptionError);
  });

  it("does not let JavaScript read the master key out", async () => {
    const { masterKey } = await createAccountKeys(PASS, FAST);
    expect(masterKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", masterKey)).rejects.toThrow();
  });
});

describe("plaintext canary", () => {
  // Everything the server would ever store or receive, serialised, must not contain
  // the passphrase, the recovery code, or any marker string from health data.
  it("leaks no plaintext into anything sent to the server", async () => {
    const marker = "CANARY-PCOS-7f3a91";
    const acct = await createAccountKeys(PASS, FAST);
    const record = await encryptRecord(acct.masterKey, ctx, { note: marker, symptoms: [marker] });

    const sentToServer = JSON.stringify({ envelope: acct.envelope, authKey: acct.authKey, record });
    for (const secret of [marker, PASS, acct.recoveryCode, acct.recoveryCode.replace(/-/g, "")]) {
      expect(sentToServer).not.toContain(secret);
    }
    // Also check the decoded bytes, not just the base64 text.
    expect(utf8.decode(fromBase64(record.ct))).not.toContain(marker);
  });
});

describe("encoding", () => {
  it("round-trips base32 for every length up to 40 bytes", () => {
    for (let n = 0; n <= 40; n++) {
      const bytes = crypto.getRandomValues(new Uint8Array(n));
      expect(fromBase32(toBase32(bytes))).toEqual(bytes);
    }
  });

  it("rejects recovery codes with invalid characters or the wrong length", () => {
    expect(() => parseRecoveryCode("ABCD-U!!!")).toThrow();
    expect(() => parseRecoveryCode("ABCD-EFGH")).toThrow("wrong length");
  });
});
