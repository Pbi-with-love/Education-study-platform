import { describeError, type Logger } from '../../../platform/logger.ts';
import { Worker } from 'node:worker_threads';
import { AppError } from '../../../platform/appError.ts';

type Job = { password: string; hash?: string };
type Pending = { hashing: boolean; resolve(value: unknown): void; reject(error: Error): void };

export function createPasswords(logger?: Logger) {
  // shortcut: one worker, add more when logins wait too long
  let worker: Worker | undefined;
  // The worker answers in order, so the oldest entry owns the next reply.
  const pending: Pending[] = [];

  function drop(dead: Worker) {
    if (worker !== dead) return;
    worker = undefined;
    for (const job of pending.splice(0)) job.reject(Error('Password worker stopped'));
  }

  function start() {
    const next = new Worker(new URL('./passwordWorker.ts', import.meta.url));
    next.on('message', ({ value }: { value?: string | boolean }) => {
      if (worker !== next) return;
      const job = pending.shift();
      if (value === undefined) job?.reject(Error('Password job failed'));
      else job?.resolve(value);
    });
    next.on('error', (error) => logger?.error({ err: describeError(error) }, 'Password worker failed'));
    next.on('exit', () => drop(next));
    // After the listeners: adding a 'message' listener refs the worker again.
    next.unref();
    return next;
  }

  async function run<T>(job: Job) {
    const hashing = job.hash === undefined;
    // 32 places, of which registrations may hold 16.
    if (pending.length >= 32 || (hashing && pending.filter((p) => p.hashing).length >= 16))
      throw new AppError('RATE_LIMITED');
    const current = (worker ??= start());
    return new Promise<T>((resolve, reject) => {
      current.postMessage(job);
      pending.push({ hashing, resolve: resolve as Pending['resolve'], reject });
    });
  }

  return {
    hash: (password: string) => run<string>({ password }),
    compare: (password: string, hash: string) => run<boolean>({ password, hash }),
    async close() {
      const dead = worker;
      if (!dead) return;
      drop(dead);
      await dead.terminate();
    },
  };
}
export type Passwords = ReturnType<typeof createPasswords>;
