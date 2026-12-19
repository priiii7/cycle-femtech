/**
 * Simulated cycle histories for evaluation. NOT real data.
 *
 * Profile parameters are assumptions informed by published app studies:
 *  - Typical cycles average 29.3 days, most between 25 and 30
 *    (Bull et al. 2019, npj Digital Medicine; 612,613 cycles).
 *  - A "consistently highly variable" group averages about 37 days, median 34
 *    (Li et al. 2020, npj Digital Medicine; Clue data, 378,000 users).
 *  - Cycles longer than 35 days define oligomenorrhea, common in PCOS.
 * Within-person spreads and the profile mix are our own assumptions, chosen to span
 * regular to highly irregular. Results describe relative performance on this
 * simulation, not accuracy on real users.
 */

export type Profile = "regular" | "moderately_irregular" | "pcos_like";

export interface SimulatedUser {
  id: number;
  profile: Profile;
  /** Cycle lengths as the user would have logged them, oldest first. */
  observed: number[];
}

/** Small seeded PRNG (mulberry32) so every run produces the same population. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next());
  const uniform = (lo: number, hi: number) => lo + (hi - lo) * next();
  const int = (lo: number, hi: number) => Math.floor(uniform(lo, hi + 1));
  return { next, normal, uniform, int };
}

export const SIM_CONFIG = {
  mix: { regular: 0.6, moderately_irregular: 0.25, pcos_like: 0.15 } as Record<Profile, number>,
  /** Chance that a period goes unlogged, merging two cycles into one long one. */
  missedLogRate: 0.03,
  cyclesPerUser: [4, 18] as const,
  minCycle: 15,
};

export function simulateUsers(count: number, seed = 2026): SimulatedUser[] {
  const r = rng(seed);
  const users: SimulatedUser[] = [];
  for (let id = 0; id < count; id++) {
    const u = r.next();
    const profile: Profile =
      u < SIM_CONFIG.mix.regular ? "regular" : u < SIM_CONFIG.mix.regular + SIM_CONFIG.mix.moderately_irregular ? "moderately_irregular" : "pcos_like";

    let draw: () => number;
    if (profile === "regular") {
      const mean = Math.min(35, Math.max(24, 29.3 + 1.8 * r.normal()));
      const sd = r.uniform(1, 3);
      draw = () => mean + sd * r.normal();
    } else if (profile === "moderately_irregular") {
      const mean = Math.min(40, Math.max(25, 31 + 3 * r.normal()));
      const sd = r.uniform(3, 6);
      draw = () => mean + sd * r.normal();
    } else {
      // Right-skewed: occasional very long cycles.
      const logMean = Math.log(r.uniform(36, 50));
      const logSd = r.uniform(0.15, 0.35);
      draw = () => Math.exp(logMean + logSd * r.normal());
    }

    const n = r.int(SIM_CONFIG.cyclesPerUser[0], SIM_CONFIG.cyclesPerUser[1]);
    const truth = Array.from({ length: n }, () => Math.max(SIM_CONFIG.minCycle, Math.round(draw())));

    // A missed period log merges a cycle with the next one.
    const observed: number[] = [];
    for (let i = 0; i < truth.length; i++) {
      if (i < truth.length - 1 && r.next() < SIM_CONFIG.missedLogRate) {
        observed.push(truth[i]! + truth[i + 1]!);
        i++;
      } else {
        observed.push(truth[i]!);
      }
    }
    users.push({ id, profile, observed });
  }
  return users;
}
