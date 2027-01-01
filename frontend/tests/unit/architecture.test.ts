import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { expect, test } from 'vitest';

const ALLOWED_SRC_ENTRIES = [
  'App.tsx',
  'app',
  'assets',
  'components',
  'features',
  'index.css',
  'lib',
  'main.tsx',
  'pages',
  'services',
  'types',
];

const FEATURE_NAMES = ['explore', 'landing', 'profile', 'room'];

function resolveRelativeTarget(fromPath: string, spec: string, allFiles: Set<string>): string {
  const raw = relative('/src', join('/src', dirname(fromPath), spec)).replace(/\\/g, '/');
  if (allFiles.has(raw)) return raw;
  for (const ext of ['.ts', '.tsx', '.css']) {
    if (allFiles.has(raw + ext)) return raw + ext;
  }
  for (const idx of ['/index.ts', '/index.tsx']) {
    if (allFiles.has(raw + idx)) return raw + idx;
  }
  return raw;
}

function isFeatureBarrel(target: string): boolean {
  const parts = target.split('/');
  return (
    parts[0] === 'features' &&
    parts.length >= 2 &&
    (parts.length === 2 || parts[2] === 'index.ts' || parts[2] === 'index.tsx' || parts[2] === 'index')
  );
}

function violations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  const allFileSet = new Set(Object.keys(files));
  const graph = new Map<string, string[]>();

  const topEntries = new Set(Object.keys(files).map((p) => p.split('/')[0]));
  for (const entry of topEntries) {
    if (!ALLOWED_SRC_ENTRIES.includes(entry)) {
      errors.push('extra-folder ' + entry);
    }
  }

  for (const [filePath, source] of Object.entries(files)) {
    const parts = filePath.split('/');
    const top = parts[0];

    if (top === 'assets') {
      if (/\.(ts|tsx|css)$/i.test(filePath)) {
        errors.push('assets-code ' + filePath);
      }
      continue;
    }

    if (!/\.(ts|tsx)$/.test(filePath)) continue;

    const edges: string[] = [];
    graph.set(filePath, edges);

    const importRe =
      /\b(?:import\s*(?:\(\s*(?:(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)\s*)*)?|(?:import|export)\s+[^;'"]*?\bfrom\s*)['"`]([^'"`]+)['"`]/g;

    for (const [, spec] of source.matchAll(importRe)) {
      const isTsxInComponentsOrFeaturesOutsideState =
        filePath.endsWith('.tsx') &&
        (top === 'components' || top === 'features') &&
        !parts.includes('state');

      if (!spec.startsWith('.')) {
        if (isTsxInComponentsOrFeaturesOutsideState && spec === '@tanstack/react-query') {
          errors.push('rule-h ' + filePath + ' -> ' + spec);
        }
        continue;
      }

      const target = resolveRelativeTarget(filePath, spec, allFileSet);
      edges.push(target);
      const tParts = target.split('/');
      const tTop = tParts[0];

      // Rule h: a .tsx in components/ or features/, outside a state/ folder,
      // also not services/, lib/http, lib/socket or @tanstack/react-query
      if (isTsxInComponentsOrFeaturesOutsideState) {
        if (
          tTop === 'services' ||
          target === 'lib/http' ||
          target === 'lib/http.ts' ||
          target === 'lib/socket' ||
          target === 'lib/socket.ts'
        ) {
          errors.push('rule-h ' + filePath + ' -> ' + target);
        }
      }

      // Rule a: lib/, types/ -> only lib/, types/
      if (top === 'lib' || top === 'types') {
        if (tTop !== 'lib' && tTop !== 'types') {
          errors.push('rule-a ' + filePath + ' -> ' + target);
        }
        continue;
      }

      // Rule b: services/ -> only services/, lib/, types/
      if (top === 'services') {
        if (tTop !== 'services' && tTop !== 'lib' && tTop !== 'types') {
          errors.push('rule-b ' + filePath + ' -> ' + target);
        }
        continue;
      }

      // Rule c: components/ui/ -> only components/ui/, lib/
      if (top === 'components' && parts[1] === 'ui') {
        if (!((tTop === 'components' && tParts[1] === 'ui') || tTop === 'lib')) {
          errors.push('rule-c ' + filePath + ' -> ' + target);
        }
        continue;
      }

      // Rule d: components/layout/ -> only components/, lib/, types/
      if (top === 'components' && parts[1] === 'layout') {
        if (tTop !== 'components' && tTop !== 'lib' && tTop !== 'types') {
          errors.push('rule-d ' + filePath + ' -> ' + target);
        }
        continue;
      }

      // Rule e: features/<x>/ -> own files, index.ts of another feature, components/ui/, services/, lib/, types/
      if (top === 'features') {
        const myFeature = parts[1];
        const allowed =
          (tTop === 'features' && tParts[1] === myFeature) ||
          (tTop === 'features' && tParts[1] !== myFeature && isFeatureBarrel(target)) ||
          (tTop === 'components' && tParts[1] === 'ui') ||
          tTop === 'services' ||
          tTop === 'lib' ||
          tTop === 'types';
        if (!allowed) {
          errors.push('rule-e ' + filePath + ' -> ' + target);
        }
        continue;
      }

      // Rule f: pages/ -> index.ts of features, components/, services/, lib/, types/
      if (top === 'pages') {
        const allowed =
          (tTop === 'features' && isFeatureBarrel(target)) ||
          tTop === 'components' ||
          tTop === 'services' ||
          tTop === 'lib' ||
          tTop === 'types';
        if (!allowed) {
          errors.push('rule-f ' + filePath + ' -> ' + target);
        }
        continue;
      }

      // Rule g: app/, App.tsx, main.tsx -> anything, but features only through index.ts
      if (top === 'app' || filePath === 'App.tsx' || filePath === 'main.tsx') {
        if (tTop === 'features' && !isFeatureBarrel(target)) {
          errors.push('rule-g ' + filePath + ' -> ' + target);
        }
      }
    }
  }

  // Cycle detection
  const visiting = new Set<string>();
  const done = new Set<string>();
  function visit(node: string) {
    if (visiting.has(node)) {
      errors.push('cycle ' + node);
      return;
    }
    if (done.has(node)) return;
    done.add(node);
    visiting.add(node);
    for (const next of graph.get(node) ?? []) {
      visit(next);
    }
    visiting.delete(node);
  }
  for (const node of graph.keys()) {
    visit(node);
  }

  return errors;
}

test('frontend boundaries hold on real src/', () => {
  const files: Record<string, string> = {};
  function walk(dir: string) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, item.name);
      if (item.isDirectory()) {
        walk(full);
      } else {
        const rel = relative('src', full).replace(/\\/g, '/');
        files[rel] = /\.(ts|tsx|css)$/.test(rel) ? readFileSync(full, 'utf8') : '';
      }
    }
  }
  walk('src');

  const topEntries = readdirSync('src').sort();
  for (const entry of topEntries) {
    expect(ALLOWED_SRC_ENTRIES, `unexpected src/ entry: ${entry}`).toContain(entry);
  }
  for (const feat of FEATURE_NAMES) {
    expect(files[`features/${feat}/index.ts`], `missing features/${feat}/index.ts`).toBeDefined();
  }
  expect(violations(files)).toEqual([]);
});

test('legacy useWebRtc and useLocalMedia modules are removed (Spec 087)', () => {
  expect(existsSync('src/features/room/media/useWebRtc.ts')).toBe(false);
  expect(existsSync('src/features/room/media/useLocalMedia.ts')).toBe(false);
});

const planted: Record<string, { files: Record<string, string>; expected: string }> = {
  'rule-a': {
    files: { 'lib/http.ts': "import '../services/authService'" },
    expected: 'rule-a',
  },
  'rule-b': {
    files: { 'services/roomService.ts': "import '../features/room/index'" },
    expected: 'rule-b',
  },
  'rule-c': {
    files: { 'components/ui/button.tsx': "import '../layout/Page'" },
    expected: 'rule-c',
  },
  'rule-d': {
    files: { 'components/layout/Sidebar.tsx': "import '../../services/authService'" },
    expected: 'rule-d',
  },
  'rule-e': {
    files: { 'features/room/components/ChatPanel.tsx': "import '../../../components/layout/Page'" },
    expected: 'rule-e',
  },
  'rule-f': {
    files: { 'pages/Explore.tsx': "import '../features/explore/ActiveRoomsSection'" },
    expected: 'rule-f',
  },
  'rule-g': {
    files: { 'app/layout.tsx': "import '../features/room/state/RoomProvider'" },
    expected: 'rule-g',
  },
  'rule-h': {
    files: {
      'features/room/components/ChatPanel.tsx': "import { useQueryClient } from '@tanstack/react-query'",
    },
    expected: 'rule-h',
  },
  cycle: {
    files: {
      'lib/a.ts': "import './b'",
      'lib/b.ts': "import './a'",
    },
    expected: 'cycle',
  },
  'extra-folder': {
    files: { 'utils/helper.ts': 'export const x = 1;' },
    expected: 'extra-folder',
  },
  'assets-code': {
    files: { 'assets/helper.ts': 'export const bad = 1;' },
    expected: 'assets-code',
  },
};

for (const [name, { files, expected }] of Object.entries(planted)) {
  test(`detects planted violation: ${name}`, () => {
    const found = violations(files).map((e) => e.split(' ')[0]);
    expect(found).toContain(expected);
  });
}
