import { parentPort } from 'node:worker_threads';
import bcrypt from 'bcryptjs';

// The sync calls make this thread do one job at a time and answer in order.
parentPort!.on('message', ({ password, hash }: { password: string; hash?: string }) => {
  try {
    parentPort!.postMessage({
      value: hash === undefined ? bcrypt.hashSync(password, 12) : bcrypt.compareSync(password, hash),
    });
  } catch {
    // bcrypt's message quotes part of the stored hash, so it is not passed on.
    parentPort!.postMessage({});
  }
});
