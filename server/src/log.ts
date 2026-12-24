import { pino, type DestinationStream, type Logger } from 'pino';

/** An error whose message we wrote ourselves, without data, so it may be logged. */
export class SafeError extends Error {}

/**
 * Messages of other errors can quote request bodies or row values, which may be
 * positions or tokens. Only the type, code and stack frames are kept.
 */
function describeError(error: unknown) {
  if (!(error instanceof Error)) return { type: typeof error };
  const { name: type, message, stack = '' } = error;
  const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined;
  const at = stack.indexOf(message);
  return {
    type,
    ...(code !== undefined && /^\w+$/.test(code) && { code }),
    ...(error instanceof SafeError && { message }),
    ...(at >= 0 && { stack: stack.slice(at + message.length).trim() }),
  };
}

export function createLogger(level: string, destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      serializers: {
        err: describeError,
        // the route pattern, never the URL: a query string can hold a position
        req: (request: { method: string; routeOptions?: { url?: string } }) => ({
          method: request.method,
          route: request.routeOptions?.url ?? null,
        }),
        res: (reply: { statusCode: number }) => ({ statusCode: reply.statusCode }),
      },
      hooks: {
        // pino falls back to the error's own message when none is given
        logMethod(args, method) {
          const [first, second] = args as unknown[];
          const err = first instanceof Error ? first : (first as { err?: unknown } | null)?.err;
          if (err === undefined || typeof second === 'string') return method.apply(this, args);
          const fields = first instanceof Error ? { err } : (first as object);
          return method.apply(this, [fields, 'error']);
        },
      },
    },
    destination,
  );
}
