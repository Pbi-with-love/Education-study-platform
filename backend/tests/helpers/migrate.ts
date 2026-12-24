import { spawnSync } from 'node:child_process';

export function migrate(databaseUrl: string) {
  const result = spawnSync('npm', ['run', 'db:migrate'], {
    cwd: new URL('../../', import.meta.url),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(result.stdout + result.stderr);
}
