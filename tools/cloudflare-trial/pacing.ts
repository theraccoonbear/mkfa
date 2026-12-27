// The pace of the measurement. The live log drops entries when they come too
// fast, so requests keep a distance from each other, and the whole run has a
// length that is known before it starts (ADR-1055).

export interface Plan {
  /** Rounds, each after a pause. */
  readonly rounds: number;
  /** Requests in one round, the clearing ones included. */
  readonly perRound: number;
  readonly idleSeconds: number;
  /** Kinds of request, one series each. */
  readonly kinds: number;
  readonly warmUp: number;
  readonly series: number;
  /** Least time between the starts of two requests. */
  readonly spacingMs: number;
  /** Pause before each series. */
  readonly coolDownSeconds: number;
  /** The longest wait for late entries, after each round and each series. */
  readonly logSeconds: number;
  /** Everything else at most: readiness, objects filled beforehand, the CPU limit and the cache. */
  readonly otherSeconds: number;
}

/** How long a run takes at most, if each request is answered within its spacing. */
export function planned(plan: Plan): number {
  const spacing = plan.spacingMs / 1000;
  const round = plan.idleSeconds + plan.perRound * spacing + plan.logSeconds;
  const series = plan.coolDownSeconds + (plan.warmUp + plan.series) * spacing + plan.logSeconds;
  return plan.rounds * round + plan.kinds * series + plan.logSeconds + plan.otherSeconds;
}

/** Where a run stops in any case: a quarter more than planned and ten minutes, for slow answers. */
export const deadline = (seconds: number) => Math.ceil(seconds * 1.25 + 600);

/** Waits before each call until `spacingMs` have passed since the start of the previous one. */
export function pacer(
  spacingMs: number,
  now: () => number = Date.now,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): () => Promise<void> {
  let last = -Infinity;
  return async () => {
    const left = last + spacingMs - now();
    if (left > 0) await wait(left);
    last = now();
  };
}

export const minutes = (seconds: number) => `${Math.ceil(seconds / 60)} min`;
