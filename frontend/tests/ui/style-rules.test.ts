import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_DIR = path.resolve(__dirname, '../../src');

// Room files are migrated in spec 031c; 031c empties this list.
export const NOT_YET: readonly string[] = [
  'pages/StudyRoom.tsx',
  'features/study-room/',
];

// Outside spec 031b May edit scope (bootstrap spinner in session provider).
const OUT_OF_SCOPE: readonly string[] = ['app/session.tsx'];

const ALLOWED_SPACE_STEPS = new Set(['0', '1', '2', '3', '4', '6', '8', '12', '16', '24']);

function isExcluded(relPath: string): boolean {
  const normalized = relPath.split(path.sep).join('/');
  return [...NOT_YET, ...OUT_OF_SCOPE].some((entry) =>
    entry.endsWith('/') ? normalized.startsWith(entry) : normalized === entry,
  );
}

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

interface Violation {
  file: string;
  line: number;
  rule: string;
  match: string;
}

const TAILWIND_PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';

const RULES: Array<{ name: string; regex: RegExp; filter?: (match: RegExpExecArray, line: string, rel: string) => boolean }> = [
  {
    name: 'raw-hex-color',
    regex: /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g,
  },
  {
    name: 'raw-rgb-color',
    regex: /\brgba?\s*\(/g,
  },
  {
    name: 'tailwind-palette-color',
    regex: new RegExp(
      `(?:^|[\\s"'\\\`:/])(?:bg|text|border|ring|from|via|to|fill|stroke|divide|outline|decoration|placeholder)-(?:(?:${TAILWIND_PALETTE})-\\d+(?:/\\d+)?|(?:white|black)(?:/\\d+)?)\\b`,
      'g',
    ),
  },
  {
    name: 'arbitrary-value',
    regex: /(?:^|[\s"'`:])(?:text|tracking|rounded|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y)-\[/g,
  },
  {
    name: 'off-scale-spacing',
    regex: /(?:^|[\s"'`:])(-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y))-(\d+(?:\.\d+)?)\b/g,
    filter: (m) => !ALLOWED_SPACE_STEPS.has(m[2]),
  },
  {
    name: 'disallowed-font-size',
    regex: /(?:^|[\s"'`:])text-(?:lg|4xl|6xl|9xl)\b/g,
  },
  {
    name: 'disallowed-font-weight',
    regex: /(?:^|[\s"'`:])font-(?:medium|semibold)\b/g,
  },
  {
    name: 'uppercase-class',
    regex: /(?:^|[\s"'`:])uppercase\b/g,
    filter: (m, line) => {
      const idx = m.index;
      const before = line.slice(Math.max(0, idx - 14), idx + m[0].length);
      return !before.includes('first-letter:uppercase');
    },
  },
  {
    name: 'wide-tracking',
    regex: /(?:^|[\s"'`:])tracking-wide(?:r|st)?\b/g,
  },
  {
    name: 'blur-class',
    regex: /(?:^|[\s"'`:])(?:backdrop-blur|blur-)/g,
  },
  {
    name: 'disallowed-motion',
    regex: /(?:^|[\s"'`:])(?:transition-all|animate-pulse)\b/g,
  },
  {
    name: 'shadow-outside-ui',
    regex: /(?:^|[\s"'`:])shadow-(?!none\b)[a-z0-9[\]-]+/g,
    filter: (_m, _line, rel) => !rel.startsWith('components/ui/'),
  },
];

describe('Source style rules (Spec 031b)', () => {
  it('has no disallowed colours, spacing, typography, blur, motion, shadow or unmarked gradients in src/', () => {
    const files = collectSourceFiles(SRC_DIR);
    const violations: Violation[] = [];

    for (const filePath of files) {
      const rel = path.relative(SRC_DIR, filePath).split(path.sep).join('/');
      if (isExcluded(rel)) continue;

      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split('\n');
      const hasDataGradient = content.includes('data-gradient');

      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
          return;
        }

        for (const rule of RULES) {
          rule.regex.lastIndex = 0;
          let m: RegExpExecArray | null;
          while ((m = rule.regex.exec(line)) !== null) {
            if (rule.filter && !rule.filter(m, line, rel)) continue;
            violations.push({
              file: rel,
              line: idx + 1,
              rule: rule.name,
              match: m[0].trim(),
            });
          }
        }

        if (!hasDataGradient && /(?:bg-gradient|radial-gradient)/.test(line)) {
          violations.push({
            file: rel,
            line: idx + 1,
            rule: 'unmarked-gradient',
            match: line.trim().slice(0, 60),
          });
        }
      });
    }

    expect(
      violations.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.match}`),
      `Found ${violations.length} style rule violation(s)`,
    ).toEqual([]);
  });
});
