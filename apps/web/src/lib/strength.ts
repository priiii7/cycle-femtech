export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  ok: boolean;
  kind: "tooShort" | "weak" | "good" | "strong";
  /** zxcvbn's own advice (English), used as extra detail in the English UI. */
  advice?: string;
}

export const MIN_LENGTH = 12;
export const MIN_SCORE = 3;

let ready: Promise<typeof import("@zxcvbn-ts/core")> | undefined;

/** Loads the dictionaries (~1 MB) only on pages that need them, the first time. */
function load() {
  ready ??= (async () => {
    const [core, common, en] = await Promise.all([
      import("@zxcvbn-ts/core"),
      import("@zxcvbn-ts/language-common"),
      import("@zxcvbn-ts/language-en"),
    ]);
    core.zxcvbnOptions.setOptions({
      graphs: common.adjacencyGraphs,
      dictionary: { ...common.dictionary, ...en.dictionary },
      translations: en.translations,
    });
    return core;
  })();
  return ready;
}

export async function checkStrength(passphrase: string, email: string): Promise<Strength> {
  const { zxcvbn } = await load();
  const result = zxcvbn(passphrase, [email, email.split("@")[0] ?? "", "femtech", "period", "cycle"]);
  const score = result.score as Strength["score"];
  if (passphrase.length < MIN_LENGTH) return { score, ok: false, kind: "tooShort" };
  if (score < MIN_SCORE) {
    return { score, ok: false, kind: "weak", advice: result.feedback.warning || result.feedback.suggestions[0] || undefined };
  }
  return { score, ok: true, kind: score === 4 ? "strong" : "good" };
}
