import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { test, expect } from 'vitest';

const order = ['identity', 'groups', 'rooms', 'sessions', 'discussion', 'progress', 'admin', 'notifications', 'social'];
const owners: Record<string, string> = {
  admin_actions: 'admin',
  users: 'identity',
  user_profiles: 'identity',
  user_settings: 'identity',
  study_groups: 'groups',
  group_members: 'groups',
  group_invitations: 'groups',
  study_rooms: 'rooms',
  room_invites: 'rooms',
  reports: 'rooms',
  room_members: 'rooms',
  room_topics: 'rooms',
  topics: 'rooms',
  room_sessions: 'sessions',
  session_participants: 'sessions',
  session_goals: 'sessions',
  pomodoro_segments: 'sessions',
  pomodoro_cycles: 'sessions',
  questions: 'discussion',
  board_questions: 'discussion', board_answers: 'discussion',
  question_votes: 'discussion',
  message_mentions: 'discussion',
  room_messages: 'discussion',
  message_reactions: 'discussion',
  notes: 'discussion',
  posts: 'discussion', post_marks: 'discussion',
  user_daily_metrics: 'progress',
  user_topic_progress: 'progress',
  achievements: 'progress',
  user_achievements: 'progress',
  activity_feed: 'progress',
  group_weeks: 'progress',
  share_links: 'progress',
  desks: 'progress', surprise_draws: 'progress',
  group_challenges: 'groups',
  group_focus: 'progress',
  notifications: 'notifications',
  user_follows: 'social', activity_sharing: 'social',
  friend_ranking: 'social',
  buddy_lists: 'social', buddy_suggestions: 'social',
  domain_events: 'platform',
};
function violations(files: Record<string, string>) {
  const errors: string[] = [];
  const graph = new Map<string, string[]>();
  const entries = new Set(Object.keys(files).map((path) => path.split('/')[0]));
  if ([...entries].sort().join() !== 'main,modules,platform,server.ts') errors.push('root');
  for (const [path, source] of Object.entries(files)) {
    const [root, name, file] = path.split('/');
    const module = root === 'modules' ? name : undefined;
    const edges: string[] = [];
    graph.set(path, edges);
    for (const [, spec] of source.matchAll(
      /\b(?:import\s*(?:\(\s*(?:(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)\s*)*)?|(?:import|export)\s+[^;'"]*?\bfrom\s*)['"`]([^'"`]+)['"`]/g,
    )) {
      if (
        module &&
        !/^(?:(?:.*\.)?(?:http|socket)|repository|index)\.ts$/.test(file) &&
        ['express', 'pg', 'socket.io'].includes(spec.split('/')[0])
      )
        errors.push('layer ' + path);
      if (!spec.startsWith('.')) continue;
      const target = relative('/src', join('/src', dirname(path), spec));
      edges.push(target);
      const [folder, other] = target.split('/');
      if (root === 'platform' && ['main', 'modules'].includes(folder)) errors.push('platform ' + path);
      if (module && folder === 'main') errors.push('direction ' + path);
      if (folder !== 'modules' || module === other) continue;
      if (target !== 'modules/' + other + '/index.ts') errors.push('door ' + path);
      if (module && order.indexOf(other) >= order.indexOf(module)) errors.push('direction ' + path);
      if (module && ['progress', 'admin', 'notifications'].includes(other)) errors.push('main-only ' + path);
    }
    const sql = source
      .toLowerCase()
      .replaceAll('"', '')
      .replace(/\s*\.\s*/g, '.');
    const tables =
      /\b(?:from|join|into|update|table|truncate)\s+(?:table\s+)?(?:only\s+)?((?:[\w.]+(?:\s+(?:as\s+)?\w+)?\s*,\s*)*(?:[\w.]*\$\{|[\w.]+))/g;
    for (const [, list] of sql.matchAll(tables)) {
      if (list.includes('${')) errors.push('dynamic ' + path);
      for (const item of list.split(',')) {
        const table = item.trim().split(/\s/)[0].split('.').at(-1)!;
        if (owners[table] && owners[table] !== 'platform' && path !== 'modules/' + owners[table] + '/repository.ts')
          errors.push('owner ' + path + ' ' + table);
      }
    }
    // platform owns domain_events, and only its events file may even name it.
    if (sql.includes('domain_events') && path !== 'platform/events.ts') errors.push('owner ' + path);
    if (/\.query\s*(?:\?\.\s*)?(?:<|\()/.test(source) && root !== 'platform' && file !== 'repository.ts')
      errors.push('query ' + path);
  }
  const visiting = new Set<string>(),
    done = new Set<string>();
  function visit(path: string) {
    if (visiting.has(path)) errors.push('cycle ' + path);
    if (done.has(path)) return;
    done.add(path);
    visiting.add(path);
    graph.get(path)?.forEach(visit);
    visiting.delete(path);
  }
  graph.forEach((_, path) => visit(path));
  return errors;
}
test('backend boundaries', () => {
  const files: Record<string, string> = {};
  function walk(dir: string) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, item.name);
      if (item.isDirectory()) walk(path);
      else files[relative('src', path)] = readFileSync(path, 'utf8');
    }
  }
  walk('src');
  expect(readdirSync('src').sort()).toEqual(['main', 'modules', 'platform', 'server.ts']);
  expect(violations(files)).toEqual([]);
});
test('every migrated table has an owner', () => {
  for (const file of readdirSync('migrations').filter((x) => x.endsWith('.sql'))) {
    for (const [, name] of readFileSync(join('migrations', file), 'utf8').matchAll(
      /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)/gi,
    ))
      expect(owners[name], name).toBeDefined();
  }
});
const planted: Record<string, Record<string, string>> = {
  door: { 'modules/rooms/service.ts': "export {x} from '../identity/repository.ts'" },
  direction: { 'modules/rooms/index.ts': "import('../sessions/index.ts')" },
  'main import': { 'modules/rooms/service.ts': "import '../../main/app.ts'" },
  cycle: { 'main/a.ts': "import './b.ts'", 'main/b.ts': "import './a.ts'" },
  owner: { 'modules/discussion/repository.ts': 'SELECT * FROM user_profiles' },
  query: { 'modules/rooms/service.ts': 'db.query()' },
  layer: { 'modules/sessions/service.ts': "import type {Server} from 'socket.io'" },
  platform: { 'platform/http.ts': "import '../modules/identity/index.ts'" },
  'owner comma': { 'modules/rooms/repository.ts': 'SELECT * FROM a, user_profiles' },
  'owner quoted': { 'modules/rooms/repository.ts': 'FROM "public"."user_profiles"' },
  'owner schema': { 'modules/rooms/repository.ts': 'FROM custom.user_profiles' },
  'owner update': { 'modules/rooms/repository.ts': 'UPDATE ONLY user_profiles SET x=1' },
  'owner truncate': { 'modules/rooms/repository.ts': 'TRUNCATE TABLE user_profiles' },
  'dynamic table': { 'modules/rooms/repository.ts': 'SELECT * FROM ${table}' },
  'query optional': { 'modules/rooms/service.ts': 'db.query?.("sql")' },
  'door template': { 'modules/rooms/service.ts': 'import(`../identity/service.ts`)' },
  'door comment': { 'modules/rooms/service.ts': "import(/* webpack */ '../identity/service.ts')" },
  'door climb': { 'modules/rooms/service.ts': "import '../../../src/modules/identity/service.ts'" },
  'layer subpath': { 'modules/rooms/service.ts': "import 'pg/lib/client'" },
  root: { 'services/x.ts': '' },
  'owner events': { 'platform/db.ts': 'DELETE FROM domain_events' },
  'main-only': { 'modules/admin/service.ts': "import '../progress/index.ts'" },
};
for (const [rule, sample] of Object.entries(planted))
  test('detects ' + rule, () => {
    expect(
      violations({
        'main/app.ts': '',
        'platform/db.ts': '',
        'server.ts': '',
        'modules/identity/index.ts': '',
        ...sample,
      }).map((x) => x.split(' ')[0]),
    ).toContain(rule === 'main import' ? 'direction' : rule.split(' ')[0]);
  });
