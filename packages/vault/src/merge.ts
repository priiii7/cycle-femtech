import type { DayLog, Symptom } from "@femtech/schemas";

/** One side of a conflict: its value (null = deleted) and when it was last changed. */
export interface Side {
  value: DayLog | null;
  at: number;
}

/**
 * Three-way merge of a day log (see ADR-003).
 *
 * `base` is the last version both sides agreed on (the last server copy this device
 * saw). `undefined` means there is no common ancestor, e.g. two devices that each
 * created a log for the same date while offline.
 *
 * Rules, per field:
 *  - only one side changed it since base → take that side's value
 *  - both changed it to the same value → that value
 *  - both changed it differently → the side changed later wins (client clock),
 *    ties broken by comparing the values, so every device makes the same choice
 * Symptoms merge per item, so "A added acne" and "B added cramps" keeps both.
 * Delete vs edit: if one side didn't change since base, the other side wins;
 * otherwise the later change wins, and a tie keeps the data.
 */
export function mergeDayLog(base: DayLog | null | undefined, local: Side, remote: Side): DayLog | null {
  const l = local.value;
  const r = remote.value;

  if (l === null || r === null) {
    if (l === null && r === null) return null;
    if (base !== undefined) {
      if (same(l, base)) return r;
      if (same(r, base)) return l;
    }
    if (local.at !== remote.at) return local.at > remote.at ? l : r;
    return l ?? r;
  }

  const b = base ?? undefined; // null base (deleted then recreated on both sides) = no common ancestor
  const pick = <K extends "flow" | "pain" | "note">(key: K): DayLog[K] => {
    const lv = l[key];
    const rv = r[key];
    if (lv === rv) return lv;
    if (b) {
      if (lv === b[key]) return rv;
      if (rv === b[key]) return lv;
    } else {
      // No ancestor: an empty field never beats a filled one.
      if (lv === undefined) return rv;
      if (rv === undefined) return lv;
    }
    return laterWins(local.at, lv, remote.at, rv);
  };

  const symptoms = mergeSymptoms(b?.symptoms, l.symptoms, r.symptoms);
  const merged: DayLog = { date: l.date, flow: pick("flow"), symptoms };
  const pain = pick("pain");
  const note = pick("note");
  if (pain !== undefined) merged.pain = pain;
  if (note !== undefined) merged.note = note;
  return merged;
}

function mergeSymptoms(base: Symptom[] | undefined, local: Symptom[], remote: Symptom[]): Symptom[] {
  const inBase = new Set(base ?? []);
  const inLocal = new Set(local);
  const inRemote = new Set(remote);
  const all = new Set([...local, ...remote, ...(base ?? [])]);
  const out: Symptom[] = [];
  for (const s of all) {
    const l = inLocal.has(s);
    const r = inRemote.has(s);
    if (l === r) {
      if (l) out.push(s);
    } else if (base === undefined) {
      out.push(s); // no ancestor: union, so nothing logged on either device is lost
    } else {
      // Exactly one side differs from base; that side made the change.
      const changedSide = l !== inBase.has(s) ? l : r;
      if (changedSide) out.push(s);
    }
  }
  // Stable order regardless of which device merged.
  return out.sort();
}

function laterWins<T>(lAt: number, lv: T, rAt: number, rv: T): T {
  if (lAt !== rAt) return lAt > rAt ? lv : rv;
  return JSON.stringify(lv ?? null) <= JSON.stringify(rv ?? null) ? lv : rv;
}

export function same(a: DayLog | null | undefined, b: DayLog | null | undefined): boolean {
  return canonical(a) === canonical(b);
}

function canonical(v: DayLog | null | undefined): string {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  return JSON.stringify({
    date: v.date,
    flow: v.flow,
    symptoms: [...v.symptoms].sort(),
    pain: v.pain ?? null,
    note: v.note ?? null,
  });
}
