import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { test, expect } from 'vitest';

const order = ['media', 'identity', 'groups', 'rooms', 'sessions', 'discussion', 'progress', 'admin', 'notifications', 'social'];
const owners: Record<string, string> = {
  admin_actions: 'admin',
  users: 'identity',
  user_profiles: 'identity',
  user_settings: 'identity',
  hall_preferences: 'identity',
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
  room_entry_attempts: 'sessions',
  room_seat_revisions: 'sessions',
  hall_table_placements: 'rooms',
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
  study_plans: 'progress',
  desks: 'progress', surprise_draws: 'progress',
  group_challenges: 'groups',
  group_focus: 'progress',
  notifications: 'notifications',
  user_follows: 'social', activity_sharing: 'social',
  friend_ranking: 'social',
  buddy_lists: 'social', buddy_suggestions: 'social',
  media_epochs: 'media',
  media_provider_rooms: 'media',
  media_provider_participants: 'media',
  domain_events: 'platform',
};
const folders = ['routes', 'services', 'repositories', 'policies', 'cache'];
function violations(files: Record<string, string>) {
  const errors: string[] = [];
  const graph = new Map<string, string[]>();
  const entries = new Set(Object.keys(files).map((path) => path.split('/')[0]));
  if ([...entries].sort().join() !== 'main,modules,platform,server.ts') errors.push('root');
  for (const [path, source] of Object.entries(files)) {
    const [root, name, file] = path.split('/');
    const module = root === 'modules' ? name : undefined;
    // modules/<name>/index.ts, or modules/<name>/<folder>/<file>.ts and nothing else.
    const parts = path.split('/');
    const folder = module && parts.length === 4 ? parts[2] : undefined;
    const index = module !== undefined && parts.length === 3 && file === 'index.ts';
    if (module && !index && !folders.includes(folder!)) errors.push('place ' + path);
    if (folder === 'cache' && module !== 'identity') errors.push('place ' + path);
    if (folder === 'routes' && !/^(?:.*\.)?(?:http|socket)\.ts$/.test(parts[3])) errors.push('place ' + path);
    const edges: string[] = [];
    graph.set(path, edges);
    for (const [, spec] of source.matchAll(
      /\b(?:import\s*(?:\(\s*(?:(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)\s*)*)?|(?:import|export)\s+[^;'"]*?\bfrom\s*)['"`]([^'"`]+)['"`]/g,
    )) {
      if (
        module &&
        !index &&
        folder !== 'routes' &&
        folder !== 'repositories' &&
        ['express', 'pg', 'socket.io'].includes(spec.split('/')[0])
      )
        errors.push('layer ' + path);
      if (!spec.startsWith('.')) continue;
      const target = relative('/src', join('/src', dirname(path), spec));
      edges.push(target);
      const [area, other, layer] = target.split('/');
      if (area === 'modules' && folder === 'policies' && ['services', 'repositories', 'routes', 'cache'].includes(layer))
        errors.push('place ' + path);
      if (area === 'modules' && folder === 'repositories' && ['services', 'routes'].includes(layer))
        errors.push('place ' + path);
      if (root === 'platform' && ['main', 'modules'].includes(area)) errors.push('platform ' + path);
      if (module && area === 'main') errors.push('direction ' + path);
      if (area !== 'modules' || module === other) continue;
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
        if (owners[table] && owners[table] !== 'platform' && !path.startsWith('modules/' + owners[table] + '/repositories/'))
          errors.push('owner ' + path + ' ' + table);
      }
    }
    // platform owns domain_events, and only its events file may even name it.
    if (sql.includes('domain_events') && path !== 'platform/events.ts') errors.push('owner ' + path);
    if (/\.query\s*(?:\?\.\s*)?(?:<|\()/.test(source) && root !== 'platform' && folder !== 'repositories')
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
  door: { 'modules/rooms/services/service.ts': "export {x} from '../../identity/repositories/repository.ts'" },
  direction: { 'modules/rooms/index.ts': "import('../sessions/index.ts')" },
  'main import': { 'modules/rooms/services/service.ts': "import '../../../main/app.ts'" },
  cycle: { 'main/a.ts': "import './b.ts'", 'main/b.ts': "import './a.ts'" },
  owner: { 'modules/discussion/repositories/repository.ts': 'SELECT * FROM user_profiles' },
  query: { 'modules/rooms/services/service.ts': 'db.query()' },
  layer: { 'modules/sessions/services/service.ts': "import type {Server} from 'socket.io'" },
  platform: { 'platform/http.ts': "import '../modules/identity/index.ts'" },
  'owner comma': { 'modules/rooms/repositories/repository.ts': 'SELECT * FROM a, user_profiles' },
  'owner quoted': { 'modules/rooms/repositories/repository.ts': 'FROM "public"."user_profiles"' },
  'owner schema': { 'modules/rooms/repositories/repository.ts': 'FROM custom.user_profiles' },
  'owner update': { 'modules/rooms/repositories/repository.ts': 'UPDATE ONLY user_profiles SET x=1' },
  'owner truncate': { 'modules/rooms/repositories/repository.ts': 'TRUNCATE TABLE user_profiles' },
  'dynamic table': { 'modules/rooms/repositories/repository.ts': 'SELECT * FROM ${table}' },
  'query optional': { 'modules/rooms/services/service.ts': 'db.query?.("sql")' },
  'door template': { 'modules/rooms/services/service.ts': 'import(`../../identity/services/service.ts`)' },
  'door comment': { 'modules/rooms/services/service.ts': "import(/* webpack */ '../../identity/services/service.ts')" },
  'door climb': { 'modules/rooms/services/service.ts': "import '../../../../src/modules/identity/services/service.ts'" },
  'layer subpath': { 'modules/rooms/services/service.ts': "import 'pg/lib/client'" },
  root: { 'services/x.ts': '' },
  'owner events': { 'platform/db.ts': 'DELETE FROM domain_events' },
  'place flat': { 'modules/rooms/service.ts': '' },
  'place deep': { 'modules/rooms/services/entry/x.ts': '' },
  'place folder': { 'modules/rooms/helpers/x.ts': '' },
  'place cache': { 'modules/rooms/cache/x.ts': '' },
  'place routes': { 'modules/rooms/routes/service.ts': '' },
  'place policy service': { 'modules/rooms/policies/policy.ts': "import '../services/service.ts'" },
  'place policy repository': { 'modules/rooms/policies/policy.ts': "import '../repositories/repository.ts'" },
  'place policy routes': { 'modules/rooms/policies/policy.ts': "import '../routes/http.ts'" },
  'place policy cache': { 'modules/identity/policies/policy.ts': "import '../cache/tokens.ts'" },
  'place repository service': { 'modules/rooms/repositories/repository.ts': "import '../services/service.ts'" },
  'place repository routes': { 'modules/rooms/repositories/repository.ts': "import '../routes/http.ts'" },
  'main-only': { 'modules/admin/services/service.ts': "import '../../progress/index.ts'" },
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
