import { z } from "zod";

// ---------- Building blocks ----------

const base64 = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/, "must be base64").max(1_000_000);

/** Lowercased and trimmed so "Priya@X.com " and "priya@x.com" are one account. */
export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

/** 32-byte authKey from @femtech/crypto, as 64 lowercase hex characters. */
export const AuthKey = z.string().regex(/^[0-9a-f]{64}$/, "must be 64 lowercase hex characters");

export const KdfParams = z.object({
  algorithm: z.literal("argon2id"),
  // Floors stop a malicious or buggy client from registering with trivially weak settings.
  memoryKiB: z.number().int().min(19 * 1024).max(1024 * 1024),
  iterations: z.number().int().min(2).max(20),
  parallelism: z.number().int().min(1).max(8),
});

export const SealedBox = z.object({
  v: z.literal(1),
  nonce: base64.length(16), // 12 bytes
  ct: base64.min(24), // at least the 16-byte GCM tag
});

export const KeyEnvelope = z.object({
  version: z.literal(1),
  salt: base64.length(24), // 16 bytes
  kdf: KdfParams,
  wrappedByPassphrase: SealedBox,
  wrappedByRecovery: SealedBox,
});

// ---------- /auth ----------

export const PreloginRequest = z.object({ email: Email });
export const PreloginResponse = z.object({ salt: base64, kdf: KdfParams });

export const RegisterRequest = z.object({
  email: Email,
  authKey: AuthKey,
  envelope: KeyEnvelope,
});

export const LoginRequest = z.object({ email: Email, authKey: AuthKey });

export const SessionResponse = z.object({
  token: z.string(),
  expiresAt: z.iso.datetime(),
  user: z.object({ id: z.uuid(), email: z.string() }),
  envelope: KeyEnvelope,
});

export const MeResponse = z.object({
  user: z.object({ id: z.uuid(), email: z.string(), createdAt: z.iso.datetime() }),
});

/** Re-authenticates with the current passphrase's authKey even though a session exists. */
export const ChangePassphraseRequest = z.object({
  currentAuthKey: AuthKey,
  newAuthKey: AuthKey,
  envelope: KeyEnvelope,
});

export const DeleteAccountRequest = z.object({ authKey: AuthKey });

export const ErrorResponse = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

// ---------- /sync ----------

/** Limits: a day log encrypts to well under 4 KB; 64 KB leaves room for future record kinds. */
export const MAX_CT_BASE64 = 90_000;
export const MAX_PUSH_BATCH = 200;
export const MAX_PULL_LIMIT = 500;

const RecordBox = z.object({
  v: z.literal(1),
  nonce: base64.length(16),
  ct: base64.min(24).max(MAX_CT_BASE64),
});

export const PushRecord = z.object({
  id: z.uuid(),
  kind: z.number().int().min(1).max(1000),
  /** The new version. Must be greater than the server's current version. */
  version: z.number().int().min(1).max(2_147_483_647),
  /** The server version this change was based on (0 for a record the server has never seen). */
  baseVersion: z.number().int().min(0).max(2_147_483_647),
  deleted: z.boolean(),
  box: RecordBox,
  /** Client clock time of the change, used only to break ties between concurrent edits. */
  clientUpdatedAt: z.iso.datetime(),
});

export const PushRequest = z.object({
  records: z
    .array(PushRecord)
    .min(1)
    .max(MAX_PUSH_BATCH)
    .refine((rs) => new Set(rs.map((r) => r.id)).size === rs.length, "record ids must be unique within a batch"),
});

export const RemoteRecord = z.object({
  id: z.uuid(),
  kind: z.number().int(),
  version: z.number().int(),
  deleted: z.boolean(),
  box: RecordBox,
  clientUpdatedAt: z.iso.datetime(),
  /** Server sequence number, as a decimal string (it's a 64-bit integer). */
  seq: z.string().regex(/^\d+$/),
});

export const PushResponse = z.object({
  accepted: z.array(z.object({ id: z.uuid(), version: z.number().int() })),
  /** Records whose baseVersion was stale. The client merges and pushes again. */
  conflicts: z.array(z.object({ id: z.uuid(), server: RemoteRecord })),
});

export const PullQuery = z.object({
  since: z.string().regex(/^\d{1,19}$/).default("0"),
  limit: z.coerce.number().int().min(1).max(MAX_PULL_LIMIT).default(200),
});

export const PullResponse = z.object({
  records: z.array(RemoteRecord),
  /** Pass as `since` next time. */
  cursor: z.string().regex(/^\d+$/),
  hasMore: z.boolean(),
});

export type PushRecord = z.infer<typeof PushRecord>;
export type PushRequest = z.infer<typeof PushRequest>;
export type RemoteRecord = z.infer<typeof RemoteRecord>;
export type PushResponse = z.infer<typeof PushResponse>;
export type PullResponse = z.infer<typeof PullResponse>;

// ---------- Health data (only ever exists in plaintext on the device) ----------

export const FLOW_LEVELS = ["none", "spotting", "light", "medium", "heavy"] as const;

export const SYMPTOMS = [
  "cramps",
  "bloating",
  "headache",
  "fatigue",
  "acne",
  "excessHairGrowth",
  "hairThinning",
  "breastTenderness",
  "lowMood",
  "anxiety",
] as const;

/** Calendar date in the user's local time, e.g. "2026-12-02". */
export const LocalDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "must be YYYY-MM-DD");

export const DayLog = z.object({
  date: LocalDate,
  flow: z.enum(FLOW_LEVELS),
  symptoms: z.array(z.enum(SYMPTOMS)).max(SYMPTOMS.length),
  /** 0 = no pain, 10 = worst imaginable. Absent if not recorded. */
  pain: z.number().int().min(0).max(10).optional(),
  note: z.string().max(2000).optional(),
});

// ---------- Doctor report (built and read only on devices; travels encrypted) ----------

export const Flag = z.object({
  id: z.string().max(40),
  title: z.string().max(120),
  summary: z.string().max(600),
  evidence: z.array(z.string().max(200)).max(20),
  basis: z.string().max(300),
  source: z.object({ label: z.string().max(120), url: z.url().max(300) }).optional(),
});

export const ReportCycle = z.object({
  start: LocalDate,
  /** null for the current, unfinished cycle. */
  length: z.number().int().nullable(),
  periodDays: z.number().int(),
  heaviestFlow: z.enum(FLOW_LEVELS),
  maxPain: z.number().int().min(0).max(10).nullable(),
  symptoms: z.array(z.enum(SYMPTOMS)),
});

export const ReportData = z.object({
  version: z.literal(1),
  generatedOn: LocalDate,
  from: LocalDate,
  to: LocalDate,
  summary: z.object({
    daysLogged: z.number().int(),
    periodsLogged: z.number().int(),
    completeCycles: z.number().int(),
    typicalCycle: z.number().nullable(),
    shortestCycle: z.number().int().nullable(),
    longestCycle: z.number().int().nullable(),
    typicalPeriodDays: z.number().nullable(),
  }),
  cycles: z.array(ReportCycle).max(60),
  symptoms: z.array(z.object({ symptom: z.enum(SYMPTOMS), days: z.number().int(), cycles: z.number().int() })),
  pain: z.object({ daysRecorded: z.number().int(), average: z.number().nullable(), max: z.number().int().nullable(), daysAt7OrMore: z.number().int() }),
  flags: z.array(Flag).max(20),
  prediction: z.object({ likely: LocalDate, earliest: LocalDate, latest: LocalDate, cyclesUsed: z.number().int() }).nullable(),
  notes: z.array(z.object({ date: LocalDate, note: z.string().max(2000) })).max(400),
});

// ---------- /shares ----------

export const MAX_SHARE_CT_BASE64 = 700_000; // ~500 KB report
export const MAX_ACTIVE_SHARES = 20;

const ShareBox = z.object({ v: z.literal(1), nonce: base64.length(16), ct: base64.min(24).max(MAX_SHARE_CT_BASE64) });
const LabelBox = z.object({ v: z.literal(1), nonce: base64.length(16), ct: base64.min(24).max(1000) });

export const CreateShareRequest = z.object({
  /** Client-chosen; bound into the report ciphertext as associated data. */
  id: z.uuid(),
  box: ShareBox,
  /** Optional name like "Dr Rao", encrypted with the user's master key so only they can read it. */
  labelBox: LabelBox.optional(),
  expiresInDays: z.number().int().min(1).max(30),
});

export const CreateShareResponse = z.object({ id: z.uuid(), token: z.string(), expiresAt: z.iso.datetime() });

export const ShareSummary = z.object({
  id: z.uuid(),
  labelBox: LabelBox.nullable(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  status: z.enum(["active", "expired", "revoked"]),
  views: z.number().int(),
  lastViewedAt: z.iso.datetime().nullable(),
});

export const ShareAccessEntry = z.object({ accessedAt: z.iso.datetime(), client: z.string(), viewer: z.string() });

export const PublicShareResponse = z.object({ id: z.uuid(), box: ShareBox, expiresAt: z.iso.datetime() });

// ---------- Types ----------

export type Flag = z.infer<typeof Flag>;
export type ReportCycle = z.infer<typeof ReportCycle>;
export type ReportData = z.infer<typeof ReportData>;
export type CreateShareRequest = z.infer<typeof CreateShareRequest>;
export type CreateShareResponse = z.infer<typeof CreateShareResponse>;
export type ShareSummary = z.infer<typeof ShareSummary>;
export type ShareAccessEntry = z.infer<typeof ShareAccessEntry>;
export type PublicShareResponse = z.infer<typeof PublicShareResponse>;

export type FlowLevel = (typeof FLOW_LEVELS)[number];
export type Symptom = (typeof SYMPTOMS)[number];
export type DayLog = z.infer<typeof DayLog>;

export type KdfParams = z.infer<typeof KdfParams>;
export type SealedBox = z.infer<typeof SealedBox>;
export type KeyEnvelope = z.infer<typeof KeyEnvelope>;
export type PreloginRequest = z.infer<typeof PreloginRequest>;
export type PreloginResponse = z.infer<typeof PreloginResponse>;
export type RegisterRequest = z.infer<typeof RegisterRequest>;
export type LoginRequest = z.infer<typeof LoginRequest>;
export type SessionResponse = z.infer<typeof SessionResponse>;
export type MeResponse = z.infer<typeof MeResponse>;
export type ErrorResponse = z.infer<typeof ErrorResponse>;
export type ChangePassphraseRequest = z.infer<typeof ChangePassphraseRequest>;
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequest>;
