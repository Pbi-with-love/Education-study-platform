import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND_ROOT = path.resolve(__dirname, '../..');
const INDEX_CSS_PATH = path.join(FRONTEND_ROOT, 'src/index.css');
const INDEX_HTML_PATH = path.join(FRONTEND_ROOT, 'index.html');

type Rgb = [number, number, number];
type Matrix3 = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];

const MACHADO_MATRICES: Record<string, Matrix3> = {
  normal: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

function parseHex(hex: string): Rgb {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Expected 6-digit hex color, got "${hex}"`);
  }
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map(srgbToLinear) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

function linearToXyz([r, g, b]: Rgb): [number, number, number] {
  return [
    0.4124564 * r + 0.3575761 * g + 0.1804375 * b,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    0.0193339 * r + 0.119192 * g + 0.9503041 * b,
  ];
}

function xyzToLab([x, y, z]: [number, number, number]): [number, number, number] {
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x / 0.95047);
  const fy = f(y / 1.0);
  const fz = f(z / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function simulateLab(hex: string, kind: keyof typeof MACHADO_MATRICES): [number, number, number] {
  const lin = parseHex(hex).map(srgbToLinear) as Rgb;
  const mat = MACHADO_MATRICES[kind];
  const sim: Rgb = [
    Math.max(0, Math.min(1, mat[0][0] * lin[0] + mat[0][1] * lin[1] + mat[0][2] * lin[2])),
    Math.max(0, Math.min(1, mat[1][0] * lin[0] + mat[1][1] * lin[1] + mat[1][2] * lin[2])),
    Math.max(0, Math.min(1, mat[2][0] * lin[0] + mat[2][1] * lin[1] + mat[2][2] * lin[2])),
  ];
  return xyzToLab(linearToXyz(sim));
}

function cie76(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function parseTokensFromBlock(blockBody: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const declRe = /(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g;
  let match: RegExpExecArray | null;
  while ((match = declRe.exec(blockBody)) !== null) {
    tokens[match[1].trim()] = match[2].trim();
  }
  return tokens;
}

function parseBaseTokens(css: string): Record<string, string> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens: Record<string, string> = {};
  const blockRe = /(?:@theme(?:\s+inline)?|:root)\s*\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(withoutComments)) !== null) {
    Object.assign(tokens, parseTokensFromBlock(match[1]));
  }
  return tokens;
}

function parseDirectionOverrides(css: string): Array<{ name: string; tokens: Record<string, string> }> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Array<{ name: string; tokens: Record<string, string> }> = [];
  const blockRe = /\[data-direction=["']([^"']+)["']\]\s*\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(withoutComments)) !== null) {
    out.push({ name: match[1], tokens: parseTokensFromBlock(match[2]) });
  }
  return out;
}

function resolveToken(tokens: Record<string, string>, name: string, depth = 0): string {
  if (depth > 8) throw new Error(`Circular token reference for ${name}`);
  const raw = tokens[name];
  if (!raw) return '';
  const varMatch = /^var\(\s*(--[a-zA-Z0-9-]+)\s*\)$/.exec(raw);
  if (varMatch) {
    return resolveToken(tokens, varMatch[1], depth + 1);
  }
  return raw;
}

const REQUIRED_TOKENS = [
  '--color-surface',
  '--color-surface-1',
  '--color-surface-2',
  '--color-surface-3',
  '--color-line',
  '--color-control',
  '--color-fg',
  '--color-fg-muted',
  '--color-fg-subtle',
  '--color-primary',
  '--color-primary-ink',
  '--color-primary-tint',
  '--color-accent',
  '--color-accent-tint',
  '--color-success',
  '--color-success-tint',
  '--color-warning',
  '--color-warning-tint',
  '--color-danger',
  '--color-danger-tint',
  '--color-info',
  '--color-info-tint',
  '--color-focus',
  '--color-phase-problem',
  '--color-phase-discussion',
  '--color-phase-solution',
  '--color-timer-focus',
  '--color-timer-break',
  '--color-scrim',
  '--color-backdrop',
  '--topbar-h',
] as const;

function assertPalette(label: string, tokens: Record<string, string>) {
  for (const name of REQUIRED_TOKENS) {
    expect(tokens[name], `[${label}] Missing token ${name}`).toBeTruthy();
  }

  const surfaces = [
    '--color-surface',
    '--color-surface-1',
    '--color-surface-2',
    '--color-surface-3',
  ] as const;

  const fg = resolveToken(tokens, '--color-fg');
  const fgMuted = resolveToken(tokens, '--color-fg-muted');
  const fgSubtle = resolveToken(tokens, '--color-fg-subtle');
  const primary = resolveToken(tokens, '--color-primary');
  const primaryInk = resolveToken(tokens, '--color-primary-ink');
  const accent = resolveToken(tokens, '--color-accent');
  const control = resolveToken(tokens, '--color-control');
  const focus = resolveToken(tokens, '--color-focus');

  const states = [
    ['--color-success', '--color-success-tint'],
    ['--color-warning', '--color-warning-tint'],
    ['--color-danger', '--color-danger-tint'],
    ['--color-info', '--color-info-tint'],
  ] as const;

  // fg on ground and surfaces 1-3 >= 7
  for (const s of surfaces) {
    const bg = resolveToken(tokens, s);
    expect(contrastRatio(fg, bg), `[${label}] fg on ${s}`).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(fgMuted, bg), `[${label}] fg-muted on ${s}`).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fgSubtle, bg), `[${label}] fg-subtle on ${s}`).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(primary, bg), `[${label}] primary on ${s}`).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(accent, bg), `[${label}] accent on ${s}`).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(control, bg), `[${label}] control on ${s}`).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(focus, bg), `[${label}] focus on ${s}`).toBeGreaterThanOrEqual(3);

    for (const [stateTok] of states) {
      const hue = resolveToken(tokens, stateTok);
      expect(contrastRatio(hue, bg), `[${label}] ${stateTok} on ${s}`).toBeGreaterThanOrEqual(4.5);
    }
  }

  // primary-ink on primary >= 7
  expect(contrastRatio(primaryInk, primary), `[${label}] primary-ink on primary`).toBeGreaterThanOrEqual(7);

  // Each state hue on its tint; fg on each tint >= 4.5
  for (const [stateTok, tintTok] of states) {
    const hue = resolveToken(tokens, stateTok);
    const tint = resolveToken(tokens, tintTok);
    expect(contrastRatio(hue, tint), `[${label}] ${stateTok} on ${tintTok}`).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fg, tint), `[${label}] fg on ${tintTok}`).toBeGreaterThanOrEqual(4.5);
  }
  for (const tintTok of ['--color-primary-tint', '--color-accent-tint'] as const) {
    const tint = resolveToken(tokens, tintTok);
    expect(contrastRatio(fg, tint), `[${label}] fg on ${tintTok}`).toBeGreaterThanOrEqual(4.5);
  }
  // Soft button: primary text on primary-tint >= 4.5
  expect(
    contrastRatio(primary, resolveToken(tokens, '--color-primary-tint')),
    `[${label}] primary on --color-primary-tint`,
  ).toBeGreaterThanOrEqual(4.5);

  // Colour blindness: success, warning, danger pairs >= 19 CIE76 Lab distance
  const success = resolveToken(tokens, '--color-success');
  const warning = resolveToken(tokens, '--color-warning');
  const danger = resolveToken(tokens, '--color-danger');
  const pairs: Array<[string, string, string, string]> = [
    ['success', success, 'warning', warning],
    ['success', success, 'danger', danger],
    ['warning', warning, 'danger', danger],
  ];

  for (const kind of Object.keys(MACHADO_MATRICES) as Array<keyof typeof MACHADO_MATRICES>) {
    for (const [n1, h1, n2, h2] of pairs) {
      const d = cie76(simulateLab(h1, kind), simulateLab(h2, kind));
      expect(d, `[${label}] ${kind} ${n1} vs ${n2} CIE76=${d.toFixed(2)}`).toBeGreaterThanOrEqual(19);
    }
  }
}

describe('Theme tokens, contrast, colour blindness, and self-hosted assets (Spec 031b)', () => {
  it('defines all required tokens and satisfies every contrast and colour-blindness rule', () => {
    const css = fs.readFileSync(INDEX_CSS_PATH, 'utf8');
    const baseTokens = parseBaseTokens(css);
    assertPalette('default', baseTokens);

    for (const override of parseDirectionOverrides(css)) {
      assertPalette(`direction-${override.name}`, { ...baseTokens, ...override.tokens });
    }
  });

  it('does not keep the old #0A0A0A surface or #B5B5FF primary hex values', () => {
    const css = fs.readFileSync(INDEX_CSS_PATH, 'utf8');
    expect(css).not.toMatch(/#0a0a0a/i);
    expect(css).not.toMatch(/#b5b5ff/i);
  });

  it('index.html and index.css reference no external host', () => {
    const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    const css = fs.readFileSync(INDEX_CSS_PATH, 'utf8');
    expect(html).not.toMatch(/https?:\/\//i);
    expect(css).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/i);
    expect(css).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/i);
  });
});
