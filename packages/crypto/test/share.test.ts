import { describe, expect, it } from "vitest";
import { decryptShare, encryptShare, fromBase64Url, generateShareKey, toBase64Url } from "../src/index.ts";

const report = { generatedOn: "2026-12-04", symptoms: ["acne"], note: "CANARY-share" };

describe("share encryption", () => {
  it("round-trips with the link key", async () => {
    const key = generateShareKey();
    const id = crypto.randomUUID();
    const box = await encryptShare(key, id, report);
    expect(await decryptShare(key, id, box)).toEqual(report);
    expect(atob(box.ct)).not.toContain("CANARY-share");
  });

  it("fails with another key, or when presented under another share id", async () => {
    const key = generateShareKey();
    const id = crypto.randomUUID();
    const box = await encryptShare(key, id, report);
    await expect(decryptShare(generateShareKey(), id, box)).rejects.toThrow();
    await expect(decryptShare(key, crypto.randomUUID(), box)).rejects.toThrow();
  });

  it("encodes keys for URLs without characters that need escaping, and back", () => {
    for (let i = 0; i < 50; i++) {
      const key = generateShareKey();
      const s = toBase64Url(key);
      expect(s).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(fromBase64Url(s)).toEqual(key);
    }
    expect(() => fromBase64Url("not/valid+")).toThrow();
  });

  it("rejects a truncated key", async () => {
    const box = await encryptShare(generateShareKey(), "x", report);
    await expect(decryptShare(new Uint8Array(16), "x", box)).rejects.toThrow("wrong length");
  });
});
