import { aeadDecrypt, aeadEncrypt, type SealedBox } from "./aead.ts";
import { utf8 } from "./encoding.ts";

/**
 * Identity of a stored record. Bound into the ciphertext as associated data, so the
 * server cannot swap a record between users, move it to another ID, or replay an old
 * version: decryption fails if any of these differ from what was encrypted.
 */
export interface RecordContext {
  userId: string;
  recordId: string;
  version: number;
  kind: number;
}

export class DecryptionError extends Error {
  constructor(message = "Record failed to decrypt: wrong key, or it was tampered with") {
    super(message);
    this.name = "DecryptionError";
  }
}

function contextAad(ctx: RecordContext): Uint8Array {
  if (!Number.isInteger(ctx.version) || ctx.version < 0) throw new Error("version must be a non-negative integer");
  if (!Number.isInteger(ctx.kind) || ctx.kind < 0) throw new Error("kind must be a non-negative integer");
  // Fixed field order, JSON-escaped values: unambiguous, unlike plain string joining.
  return utf8.encode(
    JSON.stringify(["femtech/v1/record", ctx.userId, ctx.recordId, ctx.version, ctx.kind]),
  );
}

export async function encryptRecord<T>(masterKey: CryptoKey, ctx: RecordContext, value: T): Promise<SealedBox> {
  const plaintext = utf8.encode(JSON.stringify(value));
  return aeadEncrypt(masterKey, plaintext, contextAad(ctx));
}

export async function decryptRecord<T>(masterKey: CryptoKey, ctx: RecordContext, box: SealedBox): Promise<T> {
  let plaintext: Uint8Array;
  try {
    plaintext = await aeadDecrypt(masterKey, box, contextAad(ctx));
  } catch {
    throw new DecryptionError();
  }
  return JSON.parse(utf8.decode(plaintext)) as T;
}
