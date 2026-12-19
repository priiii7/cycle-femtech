# @femtech/crypto

Client-side encryption for the FemTech platform. Health data is encrypted in the browser before it is stored or synced, so the server only ever holds ciphertext.

## Key hierarchy

```
passphrase ──Argon2id(salt)──► root secret ──HKDF──┬──► authKey      sent to server as the login secret
                                                    └──► wrappingKey  never leaves the device

masterKey (random 256-bit)   encrypts every record with AES-256-GCM
   ├─ wrapped by wrappingKey   ─┐
   └─ wrapped by recoveryKey   ─┴─► stored on the server in the KeyEnvelope
```

- **Argon2id** (64 MiB, 3 iterations) makes passphrase guessing slow.
- **HKDF** splits one root secret into two independent keys, so the value the server sees (authKey) cannot be turned into the key that unlocks data.
- **AES-256-GCM** with a fresh 96-bit nonce per record.
- **Associated data** binds each ciphertext to `userId`, `recordId`, `version` and `kind`. If the server swaps, moves or replays a record, decryption fails.
- **Non-extractable keys**: once imported into WebCrypto, keys cannot be read back by JavaScript.
- **Recovery code**: 256 random bits shown once at signup as Crockford base32 (`7K2M-9QXA-…`). It can unlock the master key and set a new passphrase.
- **Changing the passphrase** re-wraps the same master key, so no records need re-encrypting.

## API

```ts
import {
  createAccountKeys, unlockWithPassphrase, unlockWithRecoveryCode,
  rewrapForNewPassphrase, derivePassphraseKeys, encryptRecord, decryptRecord,
} from "@femtech/crypto";

// Signup
const { envelope, authKey, recoveryCode, masterKey } = await createAccountKeys(passphrase);
// POST { email, authKey, envelope } to /auth/register. Show recoveryCode to the user once.

// Login: fetch the envelope (salt + KDF params) for the email first
const { authKey } = await derivePassphraseKeys(passphrase, fromBase64(envelope.salt), envelope.kdf);
// POST { email, authKey } to /auth/login, then:
const masterKey = await unlockWithPassphrase(passphrase, envelope);

// Records
const ctx = { userId, recordId, version: 1, kind: 7 };
const box = await encryptRecord(masterKey, ctx, { date: "2026-12-02", flow: "medium" });
const log = await decryptRecord(masterKey, ctx, box);
```

## Rules for the server (apps/api)

1. **Hash the authKey again before storing it** (Argon2id or bcrypt on the server). If the database leaks, the stored hash must not work as a login.
2. Return the same "invalid credentials" response for unknown emails and wrong authKeys. For unknown emails, return a deterministic fake salt (an HMAC of the email under a server secret) so attackers can't use the salt endpoint to discover which emails have accounts.
3. Never log request bodies, authKeys, envelopes or ciphertext.

## Tests

```
npm install
npm test        # 25 tests, under 1 second
npm run typecheck
```

The tests cover passphrase and recovery unlock, wrong-key rejection, passphrase change and reset, tamper and replay detection through associated data, nonce uniqueness, non-extractable keys, and a **plaintext canary**: a marker string written into a record must not appear anywhere in what is sent to the server.

## Known limits

- In a web app, a compromised server could serve modified JavaScript that steals keys. This is out of scope for v1 (see threat model).
- A weak passphrase is still guessable offline by someone holding the envelope. The signup UI should enforce a strength meter (e.g. zxcvbn score of 3 or higher).
