import { test, expect } from 'vitest';
import { db, register } from '../../helpers/fixtures.ts';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { databaseUrl } from '../../helpers/env.ts';

test('server grant rejects missing env, unknown and suspended, grants once and repeats safely', async () => {
  const who = await register(), email = who.credentials.email;
  const dir = mkdtempSync(join(tmpdir(),'grant-'));
  const env = {...process.env};
  delete env.DATABASE_URL;
  try {
    writeFileSync(join(dir,'.env'),'DATABASE_URL='+databaseUrl);
    const missing = spawnSync(process.execPath,[resolve('scripts/grant-admin.ts'),email],{cwd:dir,env,encoding:'utf8'});
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('DATABASE_URL');
  } finally { rmSync(dir,{recursive:true}); }
  const run = (address:string,status:number) => {
    const result = spawnSync('npm',['run','--silent','admin:grant','--',address],
      {env:{...env,DATABASE_URL:databaseUrl},encoding:'utf8'});
    expect(result.status).toBe(status);
    const line = result.stdout.split('\n')[0];
    expect(line).toContain('127.0.0.1');
    expect(line).toContain(new URL(databaseUrl).pathname.slice(1));
    expect(result.stdout+result.stderr).not.toContain(address);
  };
  run('missing@example.test',1);
  await db.query("UPDATE users SET status='suspended' WHERE id=$1",[who.user.id]);
  run(email,1);
  await db.query("UPDATE users SET status='active' WHERE id=$1",[who.user.id]);
  run(email,0);
  run(email,0);
  expect((await db.query('SELECT role FROM users WHERE id=$1',[who.user.id])).rows[0].role).toBe('admin');
  expect((await db.query('SELECT actor_user_id,action,reason FROM admin_actions WHERE target_user_id=$1',[who.user.id])).rows)
    .toEqual([{actor_user_id:null,action:'role.grant',reason:'Granted on the server'}]);
});
