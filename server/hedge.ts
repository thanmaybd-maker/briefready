/**
 * Hedged requests for the AI gateway. Free tiers stall one request in a few while the next answers in a
 * second (live, 8 Dec 2026: Gemini proved itself in 0.9 s, then missed the 15 s limit on the next page
 * load). A hedged call starts a second copy only when the first has not answered after `delayMs`, keeps
 * whichever succeeds first and cancels the other, so prompt requests still cost one call.
 */
export interface HedgeOptions<T> {
  /** Whether an answer ends the race. A reply that is not a win (a busy 503) waits for the other copy. */
  wins?: (value: T) => boolean;
  /** Called with every answer that is not used, so a response body is never left open. */
  discard?: (value: T) => void;
  /** An early failure worth retrying (a busy provider) starts the copy at once instead of ending. */
  retryEarly?: (error: unknown) => boolean;
}

export function hedged<T>(run: (signal: AbortSignal) => Promise<T>, delayMs: number, signal: AbortSignal, options: HedgeOptions<T> = {}): Promise<T> {
  const wins = options.wins ?? (() => true);
  const copies = [new AbortController(), new AbortController()];
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let launched = 0;
    let inFlight = 0;
    let held: { value: T } | undefined;
    let failure: { error: unknown } | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const stopAll = () => copies.forEach((c) => c.abort());
    const cleanUp = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stopAll);
    };
    const end = () => {
      settled = true;
      cleanUp();
      if (held) resolve(held.value);
      else reject(failure?.error ?? new Error('Hedged call ended without an answer.'));
    };
    const launch = (i: number) => {
      launched += 1;
      inFlight += 1;
      let promise: Promise<T>;
      try {
        promise = run(copies[i]!.signal);
      } catch (error) {
        promise = Promise.reject(error);
      }
      promise.then((value) => {
        inFlight -= 1;
        if (settled) {
          options.discard?.(value);
          return;
        }
        if (wins(value)) {
          settled = true;
          cleanUp();
          copies[1 - i]?.abort();
          if (held) options.discard?.(held.value);
          resolve(value);
          return;
        }
        if (held) options.discard?.(value);
        else held = { value };
        // Before the copy is due, a reply that is not a win goes straight back to the caller.
        if (launched < 2) end();
        else if (inFlight === 0) end();
      }, (error: unknown) => {
        inFlight -= 1;
        if (settled) return;
        failure ??= { error };
        if (launched < 2 && !signal.aborted && options.retryEarly?.(error)) {
          clearTimeout(timer);
          launch(1);
          return;
        }
        if (launched < 2 || inFlight === 0) end();
      });
    };

    if (signal.aborted) {
      stopAll();
      reject(signal.reason instanceof Error ? signal.reason : Object.assign(new Error('Aborted.'), { name: 'AbortError' }));
      return;
    }
    signal.addEventListener('abort', stopAll, { once: true });
    launch(0);
    if (!settled) {
      timer = setTimeout(() => {
        if (!settled && launched < 2) launch(1);
      }, delayMs);
    }
  });
}
