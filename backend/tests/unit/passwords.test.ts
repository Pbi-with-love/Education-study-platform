import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Worker } from 'node:worker_threads';
import bcrypt from 'bcryptjs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createPasswords } from '../../src/modules/identity/services/passwords.ts';
import { createAuthService } from '../../src/modules/identity/services/service.ts';
import { fake, rows } from './fakes.ts';

const workers = vi.hoisted((): Worker[] => []);
vi.mock('node:worker_threads', async (original) => {
  const real = await original<typeof import('node:worker_threads')>();
  class Recorded extends real.Worker {
    constructor(...args: ConstructorParameters<typeof real.Worker>) {
      super(...args);
      workers.push(this);
    }
  }
  return { ...real, Worker: Recorded };
});

const stored = bcrypt.hashSync('password', 4);
const full = { code: 'RATE_LIMITED', status: 429, message: 'Too many requests. Try again later.' };
let passwords: ReturnType<typeof createPasswords>;
beforeEach(() => {
  workers.length = 0;
  passwords = createPasswords();
});
afterEach(async () => {
  await passwords.close();
  vi.restoreAllMocks();
});

test('an older hash still works and a new one keeps the format', async () => {
  expect(await passwords.compare('password', stored)).toBe(true);
  expect(await passwords.compare('wrong', stored)).toBe(false);
  const hash = await passwords.hash('password');
  expect(hash).toMatch(/^\$2a\$12\$.{53}$/);
  expect(bcrypt.compareSync('password', hash)).toBe(true);
});

test('32 jobs wait or run, one more is refused, and a free place is used again', async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 40 }, () => passwords.compare('password', stored)),
  );
  expect(results.filter((r) => r.status === 'fulfilled' && r.value)).toHaveLength(32);
  const refused = results.filter((r) => r.status === 'rejected');
  expect(refused).toHaveLength(8);
  for (const r of refused) expect(r.reason).toMatchObject(full);
  expect(await passwords.compare('password', stored)).toBe(true);
  expect(workers).toHaveLength(1);
});

test('registrations may hold only 16 places, so a login still gets in', async () => {
  let done = 0;
  const hashes = Array.from({ length: 16 }, () => passwords.hash('password').finally(() => done++));
  await expect(passwords.hash('password')).rejects.toMatchObject(full);
  expect(done).toBe(0);
  expect(await passwords.compare('password', stored)).toBe(true);
  expect(await Promise.all(hashes)).toHaveLength(16);
}, 30_000);

test('a broken hash fails alone', async () => {
  const results = await Promise.allSettled([
    passwords.compare('password', stored),
    passwords.compare('password', 'x'.repeat(60)),
    passwords.compare('wrong', stored),
  ]);
  expect(results).toMatchObject([
    { status: 'fulfilled', value: true },
    { status: 'rejected' },
    { status: 'fulfilled', value: false },
  ]);
  expect(workers).toHaveLength(1);
});

test('a dead worker rejects every waiting job and the next job starts a new one', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(workers).toHaveLength(0);
  const pending = Promise.allSettled(Array.from({ length: 3 }, () => passwords.hash('password')));
  expect(workers).toHaveLength(1);
  await workers[0].terminate();
  for (const result of await pending) {
    expect(result.status).toBe('rejected');
    // Anything without a 4xx status answers 500 INTERNAL.
    if (result.status === 'rejected') expect(result.reason.status ?? 500).toBe(500);
  }
  expect(await passwords.compare('password', stored)).toBe(true);
  expect(workers).toHaveLength(2);
});

test('close() rejects the pending jobs and a later job works again', async () => {
  const pending = Promise.allSettled(Array.from({ length: 3 }, () => passwords.hash('password')));
  await passwords.close();
  expect((await pending).map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
  expect(await passwords.compare('password', stored)).toBe(true);
});

test('an idle worker does not keep the process alive', async () => {
  // The interval stands in for the server that keeps the process up while a job runs.
  // No --input-type flag: a worker would inherit it and refuse to start from a file.
  const script = `
    const hold = setInterval(() => {}, 1000);
    import('./src/modules/identity/services/passwords.ts').then(async ({ createPasswords }) => {
      await createPasswords().hash('password');
      clearInterval(hold);
      console.log('done');
    });
  `;
  const { stdout } = await promisify(execFile)(process.execPath, ['-e', script], { timeout: 8000 });
  expect(stdout.trim()).toBe('done');
});

test('register hashes before it opens its transaction', async () => {
  let finish = (_hash: string) => {};
  const hash = vi.fn(() => new Promise<string>((resolve) => { finish = resolve; }));
  const transaction = vi.fn(async () => { throw Error('stop here'); });
  const auth = createAuthService({
    repo: fake({ transaction, byEmail: () => rows<never>() }),
    tokens: fake({}),
    passwords: fake({ hash }),
  });
  const registered = auth.registerUser({ email: 'a@example.test', password: 'password' });
  registered.catch(() => {});
  await vi.waitFor(() => expect(hash).toHaveBeenCalled());
  expect(transaction).not.toHaveBeenCalled();
  finish(stored);
  await expect(registered).rejects.toThrow('stop here');
});
