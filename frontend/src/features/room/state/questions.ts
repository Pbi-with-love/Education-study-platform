import type { Question } from '@nexus/contracts';
import type { RoomMessage } from './roomReducer';

/** Order open questions first, then more votes, then older creation time. */
export function sortQuestions(questions: readonly Question[]): Question[] {
  return [...questions].sort((a, b) => {
    const aAccepted = a.acceptedAnswer ? 1 : 0;
    const bAccepted = b.acceptedAnswer ? 1 : 0;
    if (aAccepted !== bAccepted) {
      return aAccepted - bAccepted;
    }
    if (a.voteCount !== b.voteCount) {
      return b.voteCount - a.voteCount;
    }
    const timeDiff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });
}

/** Count questions without an accepted answer. */
export function openCount(questions: readonly Question[]): number {
  return questions.filter((q) => q.acceptedAnswer === null).length;
}

/** Return whether the user may vote on a question (never on own or while lurking). */
export function canVote(
  questionId: string,
  askedIds: readonly string[],
  isLurking: boolean,
): boolean {
  return !isLurking && !askedIds.includes(questionId);
}

/** Return whether the user may accept an answer (asker or current controller, never lurker). */
export function canAccept(
  questionId: string,
  askedIds: readonly string[],
  canControl: boolean,
  isLurking: boolean,
): boolean {
  return !isLurking && (canControl || askedIds.includes(questionId));
}

/** Extract non-accepted loaded answers for a question and total loaded count including accepted. */
export function answersOf(
  questionId: string,
  messages: readonly RoomMessage[],
  acceptedAnswer: Question['acceptedAnswer'],
): { answers: RoomMessage[]; loadedCount: number } {
  const answers = messages.filter(
    (m) =>
      m.questionId === questionId &&
      (!acceptedAnswer || m.id !== acceptedAnswer.messageId),
  );
  return {
    answers,
    loadedCount: answers.length + (acceptedAnswer ? 1 : 0),
  };
}

/** Normalize and case-fold text (NFC, lowercase, Greek final sigma to medial sigma). */
function foldSearchText(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/\u03c2/g, '\u03c3');
}

/** Normalize a search query for loaded question matching. */
export function normalizeQuestionQuery(query: string): string {
  return foldSearchText(query.trim());
}

/** Return whether a question matches a pre-normalized query across body or accepted answer. */
export function matchesQuestionQuery(
  question: Question,
  normalizedQuery: string,
): boolean {
  if (normalizedQuery === '') {
    return true;
  }
  if (foldSearchText(question.body).includes(normalizedQuery)) {
    return true;
  }
  if (question.acceptedAnswer !== null) {
    return foldSearchText(question.acceptedAnswer.body).includes(normalizedQuery);
  }
  return false;
}

/** Filter questions by a raw query while preserving input order. */
export function filterQuestionsByQuery(
  questions: readonly Question[],
  rawQuery: string,
): Question[] {
  const normalizedQuery = normalizeQuestionQuery(rawQuery);
  if (normalizedQuery === '') {
    return [...questions];
  }
  return questions.filter((q) => matchesQuestionQuery(q, normalizedQuery));
}
