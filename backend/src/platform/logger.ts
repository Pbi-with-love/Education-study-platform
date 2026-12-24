import pino, { type DestinationStream, type Logger } from 'pino';
export type { Logger, DestinationStream };
export function createLogger({ level, stream }: { level: string; stream?: DestinationStream }) {
  return pino({ level, base: null }, stream ?? process.stdout);
}

// Never serialize Error objects directly. Even the first stack line includes the message.
export function describeError(error: unknown) {
  // The message can span lines that look like frames, so cut it off before picking the frames.
  const full = error instanceof Error ? error.stack ?? '' : '';
  const at = error instanceof Error ? full.indexOf(error.message) : -1;
  const stack = full.slice(at < 0 ? 0 : at + (error as Error).message.length)
    .split('\n').filter(line => /^    at /.test(line)).join('\n');
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    && /^[A-Z0-9]{5}$/.test(error.code)) {
    const { table, constraint } = error as { table?: string; constraint?: string };
    return { code: error.code, table, constraint, stack };
  }
  return { name: error instanceof Error ? error.name : 'Error', stack };
}

export class CommandFailure extends Error {
  constructor(label: 'Question command failed' | 'Report command failed', cause: unknown) {
    super(label, { cause });
  }
}
