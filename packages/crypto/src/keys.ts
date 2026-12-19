import { argon2id } from "hash-wasm";
import { buf, fromBase32, fromBase64, randomBytes, toBase32, toBase64, toHex, utf8 } from "./encoding.ts";
import { aeadDecrypt, aeadEncrypt, type SealedBox } from "./aead.ts";

/**
 * Key hierarchy (see ADR-001 and ADR-007):
 *
 *   passphrase --Argon2id(salt)--> rootSecret --HKDF--+--> authKey     (sent to server as login secret)
 *                                                     +--> wrappingKey (never leaves device)
 *
 *   masterKey (random 256-bit) encrypts every record.
 *   masterKey is stored on the server only in wrapped form:
 *     - wrapped by wrappingKey      (normal login)
 *     - wrapped by recoveryKey      (forgot passphrase)
 *
 * The server sees: salt, KDF params, authKey (which it hashes again before storing),
 * and the two wrapped copies of masterKey. None of these reveal masterKey.
 */

export interface KdfParams {
  algorithm: "argon2id";
  memoryKiB: number;
  iterations: number;
  parallelism: number;
}

/** OWASP-recommended minimum for Argon2id is 19 MiB, t=2, p=1. We go higher on memory. */
export const DEFAULT_KDF_PARAMS: KdfParams = {
  algorithm: "argon2id",
  memoryKiB: 64 * 1024,
  iterations: 3,
  parallelism: 1,
};

const HKDF_INFO_AUTH = "femtech/v1/auth-key";
const HKDF_INFO_WRAP = "femtech/v1/wrapping-key";
const HKDF_INFO_RECOVERY = "femtech/v1/recovery-wrapping-key";
const AAD_MASTER_KEY = "femtech/v1/master-key";

export const SALT_BYTES = 16;
export const KEY_BYTES = 32;

async function argon2(passphrase: string, salt: Uint8Array, p: KdfParams): Promise<Uint8Array> {
  if (passphrase.length === 0) throw new Error("Passphrase must not be empty");
  return argon2id({
    password: passphrase.normalize("NFKC"),
    salt,
    memorySize: p.memoryKiB,
    iterations: p.iterations,
    parallelism: p.parallelism,
    hashLength: KEY_BYTES,
    outputType: "binary",
  });
}

async function hkdfBytes(secret: Uint8Array, info: string, length = KEY_BYTES): Promise<Uint8Array> {
  const ikm = await crypto.subtle.importKey("raw", buf(secret), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: buf(utf8.encode(info)) },
    ikm,
    length * 8,
  );
  return new Uint8Array(bits);
}

async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  // Non-extractable: once imported, JavaScript cannot read the raw key back out.
  return crypto.subtle.importKey("raw", buf(raw), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export interface DerivedPassphraseKeys {
  /** Hex string sent to the server in place of the passphrase. */
  authKey: string;
  /** Used only on the device to unwrap the master key. */
  wrappingKey: CryptoKey;
}

export async function derivePassphraseKeys(
  passphrase: string,
  salt: Uint8Array,
  params: KdfParams = DEFAULT_KDF_PARAMS,
): Promise<DerivedPassphraseKeys> {
  const root = await argon2(passphrase, salt, params);
  const [authBytes, wrapBytes] = await Promise.all([
    hkdfBytes(root, HKDF_INFO_AUTH),
    hkdfBytes(root, HKDF_INFO_WRAP),
  ]);
  root.fill(0);
  const wrappingKey = await importAesKey(wrapBytes);
  wrapBytes.fill(0);
  return { authKey: toHex(authBytes), wrappingKey };
}

async function recoveryWrappingKey(recoverySecret: Uint8Array): Promise<CryptoKey> {
  // The recovery secret is 256 random bits, so no slow KDF is needed: HKDF is enough.
  const raw = await hkdfBytes(recoverySecret, HKDF_INFO_RECOVERY);
  const key = await importAesKey(raw);
  raw.fill(0);
  return key;
}

/** Formats 32 random bytes as e.g. "7K2M-9QXA-...". 52 base32 characters in groups of 4. */
export function formatRecoveryCode(secret: Uint8Array): string {
  return toBase32(secret).match(/.{1,4}/g)!.join("-");
}

export function parseRecoveryCode(code: string): Uint8Array {
  const bytes = fromBase32(code);
  if (bytes.length !== KEY_BYTES) throw new Error("Recovery code has the wrong length");
  return bytes;
}

async function wrapMasterKey(masterRaw: Uint8Array, wrappingKey: CryptoKey): Promise<SealedBox> {
  return aeadEncrypt(wrappingKey, masterRaw, utf8.encode(AAD_MASTER_KEY));
}

async function unwrapMasterKey(box: SealedBox, wrappingKey: CryptoKey): Promise<CryptoKey> {
  const raw = await aeadDecrypt(wrappingKey, box, utf8.encode(AAD_MASTER_KEY));
  const key = await importAesKey(raw);
  raw.fill(0);
  return key;
}

/** Everything the server stores for a user's keys. Contains no secret the server can use. */
export interface KeyEnvelope {
  version: 1;
  salt: string; // base64
  kdf: KdfParams;
  wrappedByPassphrase: SealedBox;
  wrappedByRecovery: SealedBox;
}

export interface NewAccountKeys {
  envelope: KeyEnvelope;
  authKey: string;
  /** Show to the user ONCE at signup. Never send it to the server. */
  recoveryCode: string;
  masterKey: CryptoKey;
}

export async function createAccountKeys(
  passphrase: string,
  params: KdfParams = DEFAULT_KDF_PARAMS,
): Promise<NewAccountKeys> {
  const salt = randomBytes(SALT_BYTES);
  const masterRaw = randomBytes(KEY_BYTES);
  const recoverySecret = randomBytes(KEY_BYTES);

  const { authKey, wrappingKey } = await derivePassphraseKeys(passphrase, salt, params);
  const recoveryKey = await recoveryWrappingKey(recoverySecret);

  const [wrappedByPassphrase, wrappedByRecovery, masterKey] = await Promise.all([
    wrapMasterKey(masterRaw, wrappingKey),
    wrapMasterKey(masterRaw, recoveryKey),
    importAesKey(masterRaw),
  ]);

  const recoveryCode = formatRecoveryCode(recoverySecret);
  masterRaw.fill(0);
  recoverySecret.fill(0);

  return {
    envelope: { version: 1, salt: toBase64(salt), kdf: params, wrappedByPassphrase, wrappedByRecovery },
    authKey,
    recoveryCode,
    masterKey,
  };
}

export async function unlockWithPassphrase(passphrase: string, envelope: KeyEnvelope): Promise<CryptoKey> {
  const { wrappingKey } = await derivePassphraseKeys(passphrase, fromBase64(envelope.salt), envelope.kdf);
  try {
    return await unwrapMasterKey(envelope.wrappedByPassphrase, wrappingKey);
  } catch {
    throw new Error("Wrong passphrase");
  }
}

export async function unlockWithRecoveryCode(code: string, envelope: KeyEnvelope): Promise<CryptoKey> {
  const secret = parseRecoveryCode(code);
  const key = await recoveryWrappingKey(secret);
  secret.fill(0);
  try {
    return await unwrapMasterKey(envelope.wrappedByRecovery, key);
  } catch {
    throw new Error("Wrong recovery code");
  }
}

/**
 * Change passphrase (or set a new one after recovery). Re-wraps the SAME master key,
 * so no records need re-encrypting. Requires the raw master key, which is why this
 * runs right after unwrapping with the old passphrase or the recovery code.
 */
export async function rewrapForNewPassphrase(
  envelope: KeyEnvelope,
  unlock: { passphrase: string } | { recoveryCode: string },
  newPassphrase: string,
  params: KdfParams = envelope.kdf,
): Promise<{ envelope: KeyEnvelope; authKey: string }> {

  let oldKey: CryptoKey;
  let box: SealedBox;
  if ("passphrase" in unlock) {
    oldKey = (await derivePassphraseKeys(unlock.passphrase, fromBase64(envelope.salt), envelope.kdf)).wrappingKey;
    box = envelope.wrappedByPassphrase;
  } else {
    const secret = parseRecoveryCode(unlock.recoveryCode);
    oldKey = await recoveryWrappingKey(secret);
    secret.fill(0);
    box = envelope.wrappedByRecovery;
  }

  let masterRaw: Uint8Array;
  try {
    masterRaw = await aeadDecrypt(oldKey, box, utf8.encode(AAD_MASTER_KEY));
  } catch {
    throw new Error("passphrase" in unlock ? "Wrong passphrase" : "Wrong recovery code");
  }

  const salt = randomBytes(SALT_BYTES);
  const { authKey, wrappingKey } = await derivePassphraseKeys(newPassphrase, salt, params);
  const wrappedByPassphrase = await wrapMasterKey(masterRaw, wrappingKey);
  masterRaw.fill(0);

  return {
    envelope: { ...envelope, salt: toBase64(salt), kdf: params, wrappedByPassphrase },
    authKey,
  };
}
