import { aeadDecrypt, aeadEncrypt, type SealedBox } from "./aead.ts";
import { buf, randomBytes, utf8 } from "./encoding.ts";

/**
 * Encryption for share links (see ADR-004).
 *
 * Each share gets a fresh random 256-bit key that has nothing to do with the user's
 * master key. The key travels only in the link's #fragment, which browsers never send
 * to servers. The ciphertext is bound to the share's id, so the server can't swap one
 * share's ciphertext into another link.
 */

export const SHARE_KEY_BYTES = 32;

export function generateShareKey(): Uint8Array {
  return randomBytes(SHARE_KEY_BYTES);
}

async function importShareKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.length !== SHARE_KEY_BYTES) throw new Error("Share key has the wrong length");
  return crypto.subtle.importKey("raw", buf(raw), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

const aad = (shareId: string) => utf8.encode(JSON.stringify(["femtech/v1/share", shareId]));

export async function encryptShare(rawKey: Uint8Array, shareId: string, value: unknown): Promise<SealedBox> {
  return aeadEncrypt(await importShareKey(rawKey), utf8.encode(JSON.stringify(value)), aad(shareId));
}

export async function decryptShare<T>(rawKey: Uint8Array, shareId: string, box: SealedBox): Promise<T> {
  const plaintext = await aeadDecrypt(await importShareKey(rawKey), box, aad(shareId));
  return JSON.parse(utf8.decode(plaintext)) as T;
}

/** URL-safe base64 without padding, for putting a key in a link. */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("Invalid base64url");
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const binary = atob(b64);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
