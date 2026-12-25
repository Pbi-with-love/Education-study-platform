import type { Mention } from '@nexus/contracts';

export interface MentionCandidate {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
}

export interface MentionRange {
  start: number;
  end: number;
}

export interface MentionQuery extends MentionRange {
  text: string;
}

export type MentionPart =
  | { type: 'text'; text: string }
  | { type: 'mention'; text: string; userId: string; username: string };

const MAX_MENTIONS = 10;
const BOUNDARY_CHAR_RE = /^[\p{L}\p{N}_]/u;

function isMentionBoundaryStart(text: string, index: number): boolean {
  return index === 0 || /\s/.test(text[index - 1]);
}

function isMentionBoundaryEnd(text: string, afterIndex: number): boolean {
  return afterIndex >= text.length || !BOUNDARY_CHAR_RE.test(text.slice(afterIndex));
}

interface MentionMatch<T extends Mention> {
  start: number;
  end: number;
  candidate: T;
}

function findMatches<T extends Mention>(
  text: string,
  candidates: readonly T[],
): MentionMatch<T>[] {
  if (!text || candidates.length === 0) return [];

  const sorted = candidates
    .filter((candidate) => candidate.username.length > 0)
    .sort((a, b) => b.username.length - a.username.length)
    .map((candidate) => ({
      candidate,
      lowerUsername: candidate.username.toLowerCase(),
    }));

  if (sorted.length === 0) return [];

  const lowerText = text.toLowerCase();
  const matches: MentionMatch<T>[] = [];
  let i = 0;

  while (i < text.length) {
    if (text[i] === '@' && isMentionBoundaryStart(text, i)) {
      let matched: MentionMatch<T> | null = null;
      for (const entry of sorted) {
        const end = i + 1 + entry.lowerUsername.length;
        if (
          end <= text.length &&
          lowerText.startsWith(entry.lowerUsername, i + 1) &&
          isMentionBoundaryEnd(text, end)
        ) {
          matched = { start: i, end, candidate: entry.candidate };
          break;
        }
      }
      if (matched) {
        matches.push(matched);
        i = matched.end;
        continue;
      }
    }
    i += 1;
  }

  return matches;
}

export function query(text: string, caret: number): MentionQuery | null {
  const end = Math.max(0, Math.min(caret, text.length));
  if (end === 0) return null;

  for (let i = end - 1; i >= 0; i -= 1) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r') return null;
    if (ch === '@') {
      if (!isMentionBoundaryStart(text, i)) return null;
      const slice = text.slice(i + 1, end);
      if (/^\s/.test(slice)) return null;
      return { start: i, end, text: slice };
    }
  }

  return null;
}

export function filterCandidates(
  people: readonly MentionCandidate[],
  search: string,
): MentionCandidate[] {
  const needle = search.toLowerCase();
  if (!needle) return [...people];
  return people.filter(
    (person) =>
      person.displayName.toLowerCase().includes(needle) ||
      person.username.toLowerCase().includes(needle),
  );
}

export function insert(
  text: string,
  range: MentionRange,
  username: string,
): { text: string; caret: number } {
  const inserted = `@${username} `;
  const nextText = `${text.slice(0, range.start)}${inserted}${text.slice(range.end)}`;
  return {
    text: nextText,
    caret: range.start + inserted.length,
  };
}

export function idsIn(text: string, people: readonly MentionCandidate[]): string[] {
  const matches = findMatches(text, people);
  const seen = new Set<string>();
  const ids: string[] = [];

  for (const match of matches) {
    const { userId } = match.candidate;
    if (seen.has(userId)) continue;
    seen.add(userId);
    ids.push(userId);
    if (ids.length >= MAX_MENTIONS) break;
  }

  return ids;
}

export function parts(text: string, mentions: readonly Mention[]): MentionPart[] {
  if (!text) return [];
  const matches = findMatches(text, mentions);
  if (matches.length === 0) {
    return [{ type: 'text', text }];
  }

  const result: MentionPart[] = [];
  let cursor = 0;

  for (const match of matches) {
    if (match.start > cursor) {
      result.push({ type: 'text', text: text.slice(cursor, match.start) });
    }
    result.push({
      type: 'mention',
      text: text.slice(match.start, match.end),
      userId: match.candidate.userId,
      username: match.candidate.username,
    });
    cursor = match.end;
  }

  if (cursor < text.length) {
    result.push({ type: 'text', text: text.slice(cursor) });
  }

  return result;
}
