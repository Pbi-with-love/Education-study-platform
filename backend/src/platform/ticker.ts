import { describeError, type Logger } from './logger.ts';
type Job = {
  everyMs: number;
  work: () => void | Promise<void>;
  timer?: NodeJS.Timeout;
  pending?: Promise<void>;
};

export function createTicker(logger: Logger) {
  const jobs = new Map<string, Job>();
  let stopped = false;
  function run(name: string) {
    if (stopped) return Promise.resolve();
    const job = jobs.get(name);
    if (!job) throw Error('Unknown job ' + name);
    return job.pending ??= Promise.resolve().then(job.work)
      .catch((error) => logger.error({ err: describeError(error) }, '[job ' + name + ']'))
      .finally(() => { job.pending = undefined; });
  }
  return {
    add(name: string, everyMs: number, work: Job['work']) {
      if (jobs.has(name)) throw Error('Duplicate job ' + name);
      jobs.set(name, { everyMs, work });
    },
    run,
    start() {
      if (stopped) return;
      for (const [name, job] of jobs)
        job.timer ??= setInterval(() => void run(name), job.everyMs);
    },
    async stop() {
      stopped = true;
      for (const job of jobs.values()) clearInterval(job.timer);
      await Promise.all([...jobs.values()].map((job) => job.pending));
    },
  };
}
