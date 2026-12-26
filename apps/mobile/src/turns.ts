/** Longest time in one go, so that the app still answers to touch. */
export const BUSY_MS = 40;

export const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** For work in small steps: awaited between two of them, it lets others in when it is time. */
export function takeTurns(): () => Promise<void> {
  let since = Date.now();
  return async () => {
    if (Date.now() - since < BUSY_MS) return;
    await nextTask();
    since = Date.now();
  };
}
