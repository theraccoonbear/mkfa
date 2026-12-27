// When a new Worker answers for good (ADR-1055). Right after a deployment,
// workers.dev can answer one request and send Cloudflare's own 404 page for the
// next, so one good answer is not enough.

export interface Readiness {
  /** Good answers in a row. */
  readonly probes: number;
  /** The least time from the first to the last of them. */
  readonly seconds: number;
  /** The most time for all probes together. */
  readonly deadline: number;
}

export const READINESS: Readiness = { probes: 5, seconds: 5, deadline: 300 };

export interface Probe {
  readonly status: number;
  readonly text: string;
  /** Whether the live log shows the request. */
  readonly logged: boolean;
  /** Milliseconds, on any clock that the start uses too. */
  readonly at: number;
}

/** Cloudflare's page for an address without a Worker; the Worker's own 404 is empty. */
export const notThereYet = ({ status, text }: Pick<Probe, 'status' | 'text'>): boolean =>
  status === 404 && /<(!doctype )?html/i.test(text);

/**
 * Takes the probes in turn and says when the Worker is ready. Cloudflare's 404
 * page and an answer missing in the live log start the count again; any other
 * answer but 200 ends the run, as it would during the measurement.
 */
export function readiness(start: number, { probes, seconds, deadline }: Readiness = READINESS) {
  let first: number | undefined;
  let good = 0;
  return (probe: Probe): boolean => {
    if (probe.status === 200 && probe.logged) {
      first ??= probe.at;
      good += 1;
      if (good >= probes && probe.at - first >= seconds * 1000) return true;
    } else if (probe.status === 200 || notThereYet(probe)) {
      first = undefined;
      good = 0;
    } else {
      throw new Error(`not ready: ${probe.status} ${probe.text.slice(0, 300)}`);
    }
    if (probe.at - start > deadline * 1000) {
      const last = probe.status === 200 ? 'not in the live log' : `status ${probe.status}`;
      throw new Error(
        `not ${probes} good answers in a row within ${deadline} s; the last: ${last}`,
      );
    }
    return false;
  };
}
