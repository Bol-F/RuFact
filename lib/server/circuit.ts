// A service that has just failed several times in a row is left alone for a short while. Waiting for it again would only
// make every visitor wait, and a search sent to it may cost a credit. The state is the running instance's own memory and
// holds a service's name and two numbers, nothing about a visitor or a text.
export interface Circuit {
  /** False while the service is being left alone. After the pause one request is let through to try it. */
  allows(service: string): boolean;
  report(service: string, ok: boolean): void;
}

/** A refusal that is about one request (a bad request, a page that does not exist). A full or a slow service is another matter. */
export const isRequestFault = (status: number) => status >= 400 && status < 500 && status !== 429 && status !== 408;

const FAILURES_IN_A_ROW = 3;
const PAUSE_MS = 60_000;
/** Failures further apart than this are not "in a row". */
const FORGET_MS = 5 * 60_000;

export function createCircuit(now: () => number = () => performance.now()): Circuit {
  const states = new Map<string, { failed: number; last: number; pausedUntil: number }>();
  return {
    allows(service) {
      const state = states.get(service);
      if (!state || state.failed < FAILURES_IN_A_ROW) return true;
      if (now() < state.pausedUntil) return false;
      // This one tries. The others keep away until it reports, or for one more pause if it never does.
      state.pausedUntil = now() + PAUSE_MS;
      return true;
    },
    report(service, ok) {
      if (ok) { states.delete(service); return; }
      const at = now();
      const before = states.get(service);
      const failed = before && at - before.last <= FORGET_MS ? before.failed + 1 : 1;
      states.set(service, { failed, last: at, pausedUntil: failed >= FAILURES_IN_A_ROW ? at + PAUSE_MS : 0 });
    },
  };
}
