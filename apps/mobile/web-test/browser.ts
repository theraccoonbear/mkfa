/** A page in a running Chromium, driven over the DevTools protocol. */
export interface Page {
  /** Sends a command and resolves with its result. */
  send(method: string, params?: object): Promise<Record<string, unknown>>;
  /** Evaluates an expression in the page; promises are awaited. */
  evaluate(expression: string): Promise<unknown>;
  on(method: string, listener: (params: never) => void): void;
  /** Closes the tab. The connection can end before the answer, so its end counts as one. */
  close(): Promise<void>;
}

export async function openPage(endpoint: string, url = 'about:blank'): Promise<Page> {
  const target = await retry(async () => {
    const response = await fetch(`${endpoint}/json/new?${encodeURIComponent(url)}`, {
      method: 'PUT',
    });
    return (await response.json()) as { webSocketDebuggerUrl: string };
  });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('cannot connect to the browser'));
  });

  let id = 0;
  const waiting = new Map<number, PromiseWithResolvers<Record<string, unknown>>>();
  const listeners = new Map<string, (params: never) => void>();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(String(data));
    if (message.id === undefined) return listeners.get(message.method)?.(message.params as never);
    const reply = waiting.get(message.id);
    waiting.delete(message.id);
    // The page has cancelled a paused request, so there is nothing left to answer.
    if (message.error?.message === 'Invalid InterceptionId.') reply?.resolve({});
    else if (message.error) reply?.reject(new Error(message.error.message));
    else reply?.resolve(message.result);
  };
  socket.onclose = () => {
    for (const reply of waiting.values()) reply.reject(new Error('the browser went away'));
  };

  const send: Page['send'] = (method, params = {}) => {
    const reply = Promise.withResolvers<Record<string, unknown>>();
    waiting.set(++id, reply);
    socket.send(JSON.stringify({ id, method, params }));
    return reply.promise;
  };
  return {
    send,
    on: (method, listener) => listeners.set(method, listener),
    async close() {
      const closed = new Promise((resolve) => socket.addEventListener('close', resolve));
      // Rejected when the tab is gone first; without a tab there is nobody to answer.
      send('Page.close').catch(() => undefined);
      await closed;
    },
    async evaluate(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (exceptionDetails) throw new Error(`in the page: ${JSON.stringify(exceptionDetails)}`);
      return (result as { value?: unknown }).value;
    },
  };
}

async function retry<T>(attempt: () => Promise<T>): Promise<T> {
  for (let left = 60; ; left--) {
    try {
      return await attempt();
    } catch (error) {
      if (left === 0) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}
