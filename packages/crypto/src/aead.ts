import { buf, fromBase64, randomBytes, toBase64 } from "./encoding.ts";

/** AES-256-GCM ciphertext plus its nonce, base64-encoded for JSON transport. */
export interface SealedBox {
  v: 1;
  nonce: string;
  ct: string;
}

export const NONCE_BYTES = 12;

/**
 * A random 96-bit nonce per message. With one master key per user and a realistic
 * number of records (thousands, not billions), the collision risk is negligible.
 */
export async function aeadEncrypt(key: CryptoKey, plaintext: Uint8Array, aad: Uint8Array): Promise<SealedBox> {
  const nonce = randomBytes(NONCE_BYTES);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: buf(nonce), additionalData: buf(aad), tagLength: 128 },
    key,
    buf(plaintext),
  );
  return { v: 1, nonce: toBase64(nonce), ct: toBase64(new Uint8Array(ct)) };
}

export async function aeadDecrypt(key: CryptoKey, box: SealedBox, aad: Uint8Array): Promise<Uint8Array> {
  if (box.v !== 1) throw new Error(`Unsupported box version: ${String(box.v)}`);
  const nonce = fromBase64(box.nonce);
  if (nonce.length !== NONCE_BYTES) throw new Error("Bad nonce length");
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: buf(nonce), additionalData: buf(aad), tagLength: 128 },
    key,
    buf(fromBase64(box.ct)),
  );
  return new Uint8Array(pt);
}
