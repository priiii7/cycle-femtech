import { tCdf, tQuantile } from "./stats.ts";

/**
 * Bayesian model of one person's cycle lengths (see ADR-002).
 *
 * Cycle lengths are modelled on a log scale, x = ln(length), because long cycles
 * are stretched out to the right: a cycle 20 days longer than usual is plausible,
 * one 20 days shorter is not. On that scale:
 *
 *   x | μ, σ²  ~ Normal(μ, σ²)
 *   μ | σ²     ~ Normal(m0, σ²/κ0)       (prior over this person's typical length)
 *   σ²         ~ Inverse-Gamma(α0, β0)   (prior over how variable they are)
 *
 * This Normal-Inverse-Gamma prior is conjugate, so the posterior after n cycles has
 * a closed form, and the prediction for the next cycle is a Student-t distribution.
 * With few cycles the t has heavy tails (wide, honest ranges); each new cycle
 * narrows it to fit the person.
 */
export interface Prior {
  m0: number;
  kappa0: number;
  alpha0: number;
  beta0: number;
}

/**
 * Default prior (v2), from published app data:
 *  - m0: typical cycle 29.3 days (Bull et al. 2019, npj Digital Medicine, 612,613 cycles).
 *  - kappa0 = 0.1: the population average counts for a tenth of one cycle, so even a
 *    single observed cycle dominates. People with PCOS-length cycles aren't pulled to 29.
 *  - alpha0 = 1, beta0 = 0.0128: the most likely within-person spread is σ ≈ 0.08
 *    (about ±2.3 days at 29 days), but the prior is deliberately weak, so a person's own
 *    variability takes over within a few cycles and early ranges are wide.
 *
 * v1 used alpha0 = 3, which behaves like six imaginary cycles of regular variability.
 * Evaluation showed it made ranges far too narrow for irregular users (56% coverage
 * for PCOS-like profiles against a target of 80%). See eval/analysis.ipynb.
 */
export const DEFAULT_PRIOR: Prior = { m0: Math.log(29.3), kappa0: 0.1, alpha0: 1, beta0: 0.0128 };

/** The original prior, kept so the evaluation can show the difference. */
export const PRIOR_V1: Prior = { m0: Math.log(29.3), kappa0: 0.1, alpha0: 3, beta0: 0.0128 };

export interface Posterior {
  m: number;
  kappa: number;
  alpha: number;
  beta: number;
  n: number;
}

export function posterior(lengths: readonly number[], prior: Prior = DEFAULT_PRIOR): Posterior {
  const xs = lengths.map(Math.log);
  const n = xs.length;
  if (n === 0) return { m: prior.m0, kappa: prior.kappa0, alpha: prior.alpha0, beta: prior.beta0, n: 0 };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const ss = xs.reduce((a, x) => a + (x - mean) ** 2, 0);
  const kappa = prior.kappa0 + n;
  return {
    m: (prior.kappa0 * prior.m0 + n * mean) / kappa,
    kappa,
    alpha: prior.alpha0 + n / 2,
    beta: prior.beta0 + ss / 2 + (prior.kappa0 * n * (mean - prior.m0) ** 2) / (2 * kappa),
    n,
  };
}

/** Predictive distribution of the next cycle's length, in days. */
export class Predictive {
  readonly df: number;
  readonly loc: number;
  readonly scale: number;

  constructor(post: Posterior) {
    this.df = 2 * post.alpha;
    this.loc = post.m;
    this.scale = Math.sqrt((post.beta * (post.kappa + 1)) / (post.alpha * post.kappa));
  }

  /** P(length ≤ days). */
  cdf(days: number): number {
    return tCdf((Math.log(days) - this.loc) / this.scale, this.df);
  }

  /** Length in days at probability p. */
  quantile(p: number): number {
    return Math.exp(this.loc + this.scale * tQuantile(p, this.df));
  }

  /**
   * Quantile given that the cycle has already lasted at least `elapsed` days.
   * Used when a period is late: the prediction moves later instead of pointing at
   * a date that has already passed.
   */
  quantileGiven(p: number, elapsed: number): number {
    const f = this.cdf(elapsed);
    if (f >= 0.999999) return elapsed;
    return this.quantile(f + p * (1 - f));
  }
}

export function predictive(lengths: readonly number[], prior: Prior = DEFAULT_PRIOR): Predictive {
  return new Predictive(posterior(lengths, prior));
}

/**
 * Empirical-Bayes prior from a training population: method of moments on each
 * person's log cycle lengths. Used by the evaluation to compare against the
 * literature-based default.
 */
export function fitPrior(people: readonly (readonly number[])[], minCycles = 4): Prior {
  const eligible = people.filter((p) => p.length >= minCycles).map((p) => p.map(Math.log));
  if (eligible.length < 10) throw new Error("need at least 10 people with enough cycles");
  const means = eligible.map((xs) => xs.reduce((a, b) => a + b, 0) / xs.length);
  const vars = eligible.map((xs, i) => xs.reduce((a, x) => a + (x - means[i]!) ** 2, 0) / (xs.length - 1));

  const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const variance = (a: number[]) => {
    const m = avg(a);
    return a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1);
  };

  const m0 = avg(means);
  const eSigma2 = avg(vars);
  const vSigma2 = variance(vars);
  const alpha0 = Math.max(2.1, (eSigma2 * eSigma2) / vSigma2 + 2);
  const beta0 = eSigma2 * (alpha0 - 1);
  // Spread of people's means, minus the part explained by sampling noise.
  const avgN = avg(eligible.map((xs) => xs.length));
  const between = Math.max(1e-6, variance(means) - eSigma2 / avgN);
  const kappa0 = Math.min(1, Math.max(0.01, eSigma2 / between));
  return { m0, kappa0, alpha0, beta0 };
}
