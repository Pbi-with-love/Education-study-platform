import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { SessionSummaryResponse } from '@nexus/contracts';
import { E2E_ORIGIN } from './helpers/origin';
import { installMockApi } from './helpers/mock-api';
import { fixtureOtherUser, fixtureUser } from '../tests/helpers/fixtures';

declare global {
  interface Window {
    __clipboardMode?: 'resolve' | 'reject';
    __clipboardWrites?: string[];
  }
}

const LONG_UNBROKEN_GOAL =
  'Summarize https://example.edu/courses/algorithms/2026/shortest-paths-dijkstra-bellman-ford-floyd-warshall-recap-notes';

const SUMMARIES: Record<string, { status: number; body: SessionSummaryResponse | { ok: false; code: string; message: string } }> = {
  'session-mixed': {
    status: 200,
    body: {
      ok: true,
      summary: {
        sessionId: 'session-mixed',
        startedAt: '2026-12-20T10:00:00.000Z',
        endedAt: '2026-12-20T10:45:00.000Z',
        room: { id: 'room-1', title: 'DSA - Graph Sprint', goalsDone: 4, goalsTotal: 7 },
        me: {
          studyMinutes: 45,
          focusMinutes: 25,
          goals: [
            { id: 'g-1', text: 'Finish Dijkstra notes', done: true },
            { id: 'g-2', text: 'Solve 2 BFS problems', done: false },
            { id: 'g-3', text: 'Write Bellman-Ford proof', done: false },
          ],
        },
        questions: { total: 2, answered: 1 },
        participants: [
          {
            userId: fixtureUser.id,
            username: fixtureUser.username,
            displayName: fixtureUser.displayName,
            avatarUrl: fixtureUser.avatarUrl,
            focusMinutes: 25,
          },
          {
            userId: fixtureOtherUser.id,
            username: fixtureOtherUser.username,
            displayName: fixtureOtherUser.displayName,
            avatarUrl: fixtureOtherUser.avatarUrl,
            focusMinutes: 20,
          },
        ],
      },
    },
  },
  'session-complete': {
    status: 200,
    body: {
      ok: true,
      summary: {
        sessionId: 'session-complete',
        startedAt: '2026-12-20T11:00:00.000Z',
        endedAt: '2026-12-20T11:30:00.000Z',
        room: { id: 'room-1', title: 'DSA - Graph Sprint', goalsDone: 5, goalsTotal: 5 },
        me: {
          studyMinutes: 30,
          focusMinutes: 25,
          goals: [
            { id: 'g-c1', text: 'Finish Dijkstra notes', done: true },
            { id: 'g-c2', text: 'Solve 2 BFS problems', done: true },
          ],
        },
        questions: { total: 0, answered: 0 },
        participants: [
          {
            userId: fixtureUser.id,
            username: fixtureUser.username,
            displayName: fixtureUser.displayName,
            avatarUrl: fixtureUser.avatarUrl,
            focusMinutes: 25,
          },
        ],
      },
    },
  },
  'session-empty': {
    status: 200,
    body: {
      ok: true,
      summary: {
        sessionId: 'session-empty',
        startedAt: '2026-12-20T12:00:00.000Z',
        endedAt: '2026-12-20T12:20:00.000Z',
        room: { id: 'room-1', title: 'DSA - Graph Sprint', goalsDone: 0, goalsTotal: 0 },
        me: { studyMinutes: 20, focusMinutes: 0, goals: [] },
        questions: { total: 0, answered: 0 },
        participants: [],
      },
    },
  },
  'session-long': {
    status: 200,
    body: {
      ok: true,
      summary: {
        sessionId: 'session-long',
        startedAt: '2026-12-20T13:00:00.000Z',
        endedAt: '2026-12-20T13:50:00.000Z',
        room: { id: 'room-1', title: 'Distributed Systems Reading Group', goalsDone: 1, goalsTotal: 3 },
        me: {
          studyMinutes: 50,
          focusMinutes: 25,
          goals: [
            { id: 'g-l1', text: 'Read section 1', done: true },
            { id: 'g-l2', text: LONG_UNBROKEN_GOAL, done: false },
          ],
        },
        questions: { total: 1, answered: 1 },
        participants: [],
      },
    },
  },
  'session-banned': {
    status: 403,
    body: { ok: false, code: 'BANNED', message: 'You are banned from this room.' },
  },
  'session-missing': {
    status: 404,
    body: { ok: false, code: 'SESSION_NOT_FOUND', message: 'Session not found.' },
  },
};

async function installSummaryMocks(page: Page) {
  await installMockApi(page);
  await page.route('http://127.0.0.1:4999/api/sessions/*/summary', async (route) => {
    const url = new URL(route.request().url());
    const match = url.pathname.match(/^\/api\/sessions\/([^/]+)\/summary$/);
    const id = match?.[1] ?? '';
    const entry = SUMMARIES[id];
    if (!entry) {
      return route.fallback();
    }
    return route.fulfill({
      status: entry.status,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': E2E_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify(entry.body),
    });
  });
}

async function installClipboardStub(page: Page) {
  await page.addInitScript(() => {
    window.__clipboardMode = 'resolve';
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          if (window.__clipboardMode === 'reject') {
            return Promise.reject(new DOMException('Clipboard denied', 'NotAllowedError'));
          }
          window.__clipboardWrites?.push(text);
          return Promise.resolve();
        },
      },
    });
  });
}

async function login(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

async function assertClean(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `${label}: horizontal overflow ${overflow}px`).toBeLessThanOrEqual(1);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`),
    `${label}: axe violations`,
  ).toEqual([]);
}

test.describe('Spec 066: Session recap personal goals and copy unfinished goals', () => {
  test('desktop 1440x900: mixed goals copy, denial manual recovery, session switch reset, and state coverage', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installClipboardStub(page);
    await installSummaryMocks(page);
    await login(page);

    await page.goto('/sessions/session-mixed/summary');
    await expect(page.getByText('1 of 3 completed')).toBeVisible();
    await expect(page.getByText('4 of 7 goals completed')).toBeVisible();
    await expect(page.getByText('45 min')).toBeVisible();
    await expect(page.getByText('25 min').first()).toBeVisible();

    const initialWrites = await page.evaluate(() => window.__clipboardWrites ?? []);
    expect(initialWrites).toEqual([]);

    const copyBtn = page.getByRole('button', { name: /Copy unfinished goals/i });
    await copyBtn.click();

    await expect(page.getByRole('status')).toContainText(/Copied 2 unfinished goals/i);
    const writes = await page.evaluate(() => window.__clipboardWrites ?? []);
    expect(writes).toEqual(['Solve 2 BFS problems\nWrite Bellman-Ford proof']);
    await assertClean(page, '1440 mixed copied');

    // Simulate clipboard denial -> recoverable alert + selectable read-only textbox
    await page.evaluate(() => {
      window.__clipboardMode = 'reject';
    });
    await copyBtn.click();

    await expect(page.getByRole('alert')).toBeVisible();
    const fallbackBox = page.getByRole('textbox', { name: /Unfinished goals/i });
    await expect(fallbackBox).toBeVisible();
    await expect(fallbackBox).toHaveValue('Solve 2 BFS problems\nWrite Bellman-Ford proof');
    await fallbackBox.focus();
    const selectedText = await page.evaluate(() => {
      const el = document.activeElement as HTMLTextAreaElement | null;
      return el ? el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0) : '';
    });
    expect(selectedText).toBe('Solve 2 BFS problems\nWrite Bellman-Ford proof');
    await assertClean(page, '1440 denial fallback');

    // Switch to all-complete session -> stale feedback cleared, no copy button
    await page.goto('/sessions/session-complete/summary');
    await expect(page.getByText('2 of 2 completed')).toBeVisible();
    await expect(page.getByText('All personal goals completed.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Copy unfinished goals/i })).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await assertClean(page, '1440 all complete');

    // No goals, banned, unavailable states
    await page.goto('/sessions/session-empty/summary');
    await expect(page.getByText('0 of 0 completed')).toBeVisible();
    await expect(page.getByText('You set no goals in this session.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Copy unfinished goals/i })).toHaveCount(0);

    await page.goto('/sessions/session-banned/summary');
    await expect(page.getByText('You can no longer see this session.')).toBeVisible();

    await page.goto('/sessions/session-missing/summary');
    await expect(page.getByText(/There is no summary for this session/i)).toBeVisible();
  });

  test('mobile 375x812: long unbroken goal text and denial fallback remain usable without overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installClipboardStub(page);
    await installSummaryMocks(page);
    await login(page);

    await page.evaluate(() => {
      window.__clipboardMode = 'reject';
    });
    await page.goto('/sessions/session-long/summary');
    await expect(page.getByText('1 of 2 completed')).toBeVisible();
    await expect(page.getByText(LONG_UNBROKEN_GOAL)).toBeVisible();

    const copyBtn = page.getByRole('button', { name: /Copy unfinished goals/i });
    const box = await copyBtn.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await assertClean(page, '375 long initial');

    await copyBtn.click();
    const fallbackBox = page.getByRole('textbox', { name: /Unfinished goals/i });
    await expect(fallbackBox).toBeVisible();
    await expect(fallbackBox).toHaveValue(LONG_UNBROKEN_GOAL);
    await assertClean(page, '375 long denial fallback');
  });
});
