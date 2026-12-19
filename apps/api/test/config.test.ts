import { describe, expect, it } from "vitest";
import { parseServerSecret } from "../src/config.ts";

describe("parseServerSecret", () => {
  it("decodes 32 bytes of base64", () => {
    const b64 = Buffer.alloc(32, 7).toString("base64");
    expect(parseServerSecret(b64)).toEqual(new Uint8Array(32).fill(7));
  });
  it("hashes any other long string to 32 bytes", () => {
    const k = parseServerSecret("abc+/=\nCRON_SECRET=xyz-some-long-pasted-value");
    expect(k?.length).toBe(32);
    expect(parseServerSecret("abc+/=\nCRON_SECRET=xyz-some-long-pasted-value")).toEqual(k);
  });
  it("rejects short secrets", () => {
    expect(parseServerSecret("too-short")).toBeNull();
    expect(parseServerSecret(Buffer.alloc(16).toString("base64"))).toBeNull();
  });
});
