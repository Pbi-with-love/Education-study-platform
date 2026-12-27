import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark } from 'lucide-react';
import type { Question } from '@nexus/contracts';
import { Button } from '../../../../components/ui/button';
import type { MentionCandidate } from '../../../chat';
import type { ContentAction, Role } from '../../state/moderation';
import {
  filterBookmarkedQuestions,
  pruneBookmarkIds,
  toggleBookmarkId,
} from '../../state/questionBookmarks';
import {
  answersOf,
  canAccept,
  canVote,
  filterQuestionsByQuery,
  matchesQuestionQuery,
  normalizeQuestionQuery,
  sortQuestions,
} from '../../state/questions';
import type { CommandResult } from '../../state/RoomProvider';
import type { OlderState, OutboxMessage, RoomMessage } from '../../state/roomReducer';
import { AskForm } from './AskForm';
import { QuestionCard } from './QuestionCard';
import { QuestionSearch } from './QuestionSearch';

interface QuestionsPanelProps {
  roomId?: string;
  sessionId?: string | null;
  selfName: string;
  currentUserId?: string;
  mentionCandidates?: readonly MentionCandidate[];
  isLurking: boolean;
  canControl: boolean;
  isLive: boolean;
  chatLocked: boolean;
  questions: Question[];
  askedIds: string[];
  votedIds: string[];
  messages: RoomMessage[];
  outbox: OutboxMessage[];
  hasOlder?: boolean;
  olderStatus?: OlderState['status'];
  onLoadOlderMessages?: () => void;
  expandedIds: string[];
  focusQuestionRequest?: { id: string; seq: number } | null;
  askAnonymous: boolean;
  onAskAnonymousChange: (isAnonymous: boolean) => void;
  onToggleExpand: (questionId: string) => void;
  onAskQuestion: (body: string, isAnonymous: boolean) => Promise<CommandResult>;
  onVoteQuestion: (questionId: string, vote: boolean) => Promise<void>;
  onAcceptAnswer: (questionId: string, messageId: string) => Promise<void>;
  onSendAnswer: (questionId: string, body: string) => boolean;
  onRetryMessage: (clientMessageId: string) => void;
  onDeleteMessage: (clientMessageId: string) => void;
  myRole?: Role;
  listRef?: React.RefObject<HTMLDivElement | null>;
  onQuestionAction?: (
    action: ContentAction,
    question: Question,
    triggerEl: HTMLButtonElement | null,
  ) => void;
  onMessageAction?: (
    action: ContentAction,
    message: RoomMessage,
    triggerEl: HTMLButtonElement | null,
  ) => void;
  onPinAnswer?: (
    target: { id: string; body: string; senderName: string | null },
    triggerEl: HTMLButtonElement | null,
  ) => void;
}

type QuestionFilter = 'all' | 'open' | 'resolved';

const EMPTY_BOOKMARK_IDS: ReadonlySet<string> = new Set();

function scrollAndFocusQuestion(
  card: HTMLElement | null | undefined,
  btn: HTMLButtonElement | null | undefined,
): void {
  if (card && typeof card.scrollIntoView === 'function') {
    card.scrollIntoView({ block: 'nearest' });
  }
  btn?.focus();
}

export const QuestionsPanel: React.FC<QuestionsPanelProps> = ({
  roomId,
  sessionId,
  selfName,
  currentUserId,
  mentionCandidates = [],
  isLurking,
  canControl,
  isLive,
  chatLocked,
  questions,
  askedIds,
  votedIds,
  messages,
  outbox,
  hasOlder = false,
  olderStatus = 'idle',
  onLoadOlderMessages,
  expandedIds,
  focusQuestionRequest,
  askAnonymous,
  onAskAnonymousChange,
  onToggleExpand,
  onAskQuestion,
  onVoteQuestion,
  onAcceptAnswer,
  onSendAnswer,
  onRetryMessage,
  onDeleteMessage,
  myRole = 'member',
  listRef,
  onQuestionAction,
  onMessageAction,
  onPinAnswer,
}) => {
  const [filter, setFilter] = useState<QuestionFilter>('all');
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);
  const userScope = currentUserId ?? selfName;
  const searchScope = `${roomId ?? ''}\0${userScope}`;
  const bookmarkScope = `${roomId ?? ''}\0${sessionId ?? ''}\0${userScope}`;
  const [searchState, setSearchState] = useState<{ scope: string; query: string }>(() => ({
    scope: searchScope,
    query: '',
  }));
  const searchQuery = searchState.scope === searchScope ? searchState.query : '';
  const [bookmarkState, setBookmarkState] = useState<{
    scope: string;
    ids: ReadonlySet<string>;
    bookmarkedOnly: boolean;
  }>(() => ({
    scope: bookmarkScope,
    ids: new Set(),
    bookmarkedOnly: false,
  }));
  const validQuestionIds = useMemo(
    () => new Set(questions.map((q) => q.id)),
    [questions],
  );
  const rawBookmarkIds =
    bookmarkState.scope === bookmarkScope ? bookmarkState.ids : EMPTY_BOOKMARK_IDS;
  const activeBookmarkIds = useMemo(
    () => pruneBookmarkIds(rawBookmarkIds, validQuestionIds),
    [rawBookmarkIds, validQuestionIds],
  );
  const bookmarkedOnly =
    bookmarkState.scope === bookmarkScope ? bookmarkState.bookmarkedOnly : false;
  const [draftState, setDraftState] = useState<{
    scope: string;
    byQuestionId: Record<string, string>;
  }>(() => ({ scope: userScope, byQuestionId: {} }));
  const activeDrafts = draftState.scope === userScope ? draftState.byQuestionId : {};
  const [votingIds, setVotingIds] = useState<ReadonlySet<string>>(() => new Set());
  const votingIdsRef = useRef<Set<string>>(new Set());
  const lastHandledFocusSeqRef = useRef<number | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const answersButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const bookmarkButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const bookmarkedToggleRef = useRef<HTMLButtonElement | null>(null);
  const showAllButtonRef = useRef<HTMLButtonElement | null>(null);
  const pendingBookmarkFocusRef = useRef<
    { type: 'question'; questionId: string } | { type: 'empty' } | null
  >(null);

  useEffect(() => {
    setSearchState((prev) =>
      prev.scope === searchScope ? prev : { scope: searchScope, query: '' },
    );
  }, [searchScope]);

  useEffect(() => {
    setBookmarkState((prev) => {
      if (prev.scope !== bookmarkScope) {
        return { scope: bookmarkScope, ids: new Set(), bookmarkedOnly: false };
      }
      const pruned = pruneBookmarkIds(prev.ids, validQuestionIds);
      if (pruned === prev.ids) {
        return prev;
      }
      return { ...prev, ids: pruned };
    });
  }, [bookmarkScope, validQuestionIds]);

  function handleSearchChange(query: string): void {
    setSearchState({ scope: searchScope, query });
  }

  useEffect(() => {
    const validIds = new Set(questions.map((q) => q.id));
    setDraftState((prev) => {
      if (prev.scope !== userScope) {
        return { scope: userScope, byQuestionId: {} };
      }
      const keys = Object.keys(prev.byQuestionId);
      const hasStale = keys.some((id) => !validIds.has(id));
      if (!hasStale) {
        return prev;
      }
      const nextByQuestionId: Record<string, string> = {};
      for (const id of keys) {
        if (validIds.has(id)) {
          nextByQuestionId[id] = prev.byQuestionId[id];
        }
      }
      return { scope: prev.scope, byQuestionId: nextByQuestionId };
    });
  }, [userScope, questions]);

  function handleAnswerDraftChange(questionId: string, value: string): void {
    setDraftState((prev) => {
      const base = prev.scope === userScope ? prev.byQuestionId : {};
      if (value === '') {
        if (!(questionId in base) && prev.scope === userScope) {
          return prev;
        }
        const next = { ...base };
        delete next[questionId];
        return { scope: userScope, byQuestionId: next };
      }
      if (prev.scope === userScope && base[questionId] === value) {
        return prev;
      }
      return {
        scope: userScope,
        byQuestionId: { ...base, [questionId]: value },
      };
    });
  }

  const sortedQuestions = useMemo(() => sortQuestions(questions), [questions]);
  const normalizedQuery = useMemo(() => normalizeQuestionQuery(searchQuery), [searchQuery]);
  const searchedQuestions = useMemo(
    () => filterQuestionsByQuery(sortedQuestions, searchQuery),
    [sortedQuestions, searchQuery],
  );
  const bookmarkFilteredQuestions = useMemo(
    () =>
      bookmarkedOnly
        ? filterBookmarkedQuestions(searchedQuestions, activeBookmarkIds)
        : searchedQuestions,
    [bookmarkedOnly, searchedQuestions, activeBookmarkIds],
  );
  const openQuestions = useMemo(
    () => bookmarkFilteredQuestions.filter((q) => q.acceptedAnswer === null),
    [bookmarkFilteredQuestions],
  );
  const resolvedQuestions = useMemo(
    () => bookmarkFilteredQuestions.filter((q) => q.acceptedAnswer !== null),
    [bookmarkFilteredQuestions],
  );

  const visibleQuestions =
    filter === 'open'
      ? openQuestions
      : filter === 'resolved'
        ? resolvedQuestions
        : bookmarkFilteredQuestions;

  const filterOptions: ReadonlyArray<{ key: QuestionFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: bookmarkFilteredQuestions.length },
    { key: 'open', label: 'Open', count: openQuestions.length },
    { key: 'resolved', label: 'Resolved', count: resolvedQuestions.length },
  ];

  function handleToggleBookmark(questionId: string): void {
    const wasBookmarked = activeBookmarkIds.has(questionId);
    if (bookmarkedOnly && wasBookmarked) {
      const idx = visibleQuestions.findIndex((q) => q.id === questionId);
      if (idx !== -1) {
        const remaining = visibleQuestions.filter((q) => q.id !== questionId);
        if (remaining.length > 0) {
          const nextTarget = remaining[Math.min(idx, remaining.length - 1)];
          pendingBookmarkFocusRef.current = { type: 'question', questionId: nextTarget.id };
        } else {
          pendingBookmarkFocusRef.current = { type: 'empty' };
        }
      }
    }

    setBookmarkState((prev) => {
      const baseIds =
        prev.scope === bookmarkScope
          ? pruneBookmarkIds(prev.ids, validQuestionIds)
          : EMPTY_BOOKMARK_IDS;
      const baseOnly = prev.scope === bookmarkScope ? prev.bookmarkedOnly : false;
      return {
        scope: bookmarkScope,
        ids: toggleBookmarkId(baseIds, questionId),
        bookmarkedOnly: baseOnly,
      };
    });
  }

  function handleToggleBookmarkedOnly(): void {
    setBookmarkState((prev) => {
      const baseIds =
        prev.scope === bookmarkScope
          ? pruneBookmarkIds(prev.ids, validQuestionIds)
          : EMPTY_BOOKMARK_IDS;
      const baseOnly = prev.scope === bookmarkScope ? prev.bookmarkedOnly : false;
      return {
        scope: bookmarkScope,
        ids: baseIds,
        bookmarkedOnly: !baseOnly,
      };
    });
  }

  function handleShowAllQuestions(): void {
    setBookmarkState((prev) =>
      prev.scope === bookmarkScope
        ? { ...prev, bookmarkedOnly: false }
        : { scope: bookmarkScope, ids: new Set(), bookmarkedOnly: false },
    );
    setFilter('all');
    setSearchState({ scope: searchScope, query: '' });
  }

  useEffect(() => {
    const pending = pendingBookmarkFocusRef.current;
    if (!pending) return;
    pendingBookmarkFocusRef.current = null;
    if (pending.type === 'question') {
      bookmarkButtonRefs.current[pending.questionId]?.focus();
    } else {
      (showAllButtonRef.current ?? bookmarkedToggleRef.current)?.focus();
    }
  }, [visibleQuestions, bookmarkedOnly]);

  useEffect(() => {
    if (!focusQuestionRequest) return;
    if (focusQuestionRequest.seq === lastHandledFocusSeqRef.current) return;
    lastHandledFocusSeqRef.current = focusQuestionRequest.seq;

    const target = sortedQuestions.find((q) => q.id === focusQuestionRequest.id);
    const hiddenByFilter =
      target !== undefined &&
      ((filter === 'open' && target.acceptedAnswer !== null) ||
        (filter === 'resolved' && target.acceptedAnswer === null));
    const hiddenBySearch =
      target !== undefined &&
      normalizedQuery !== '' &&
      !matchesQuestionQuery(target, normalizedQuery);
    const hiddenByBookmark =
      target !== undefined &&
      bookmarkedOnly &&
      !activeBookmarkIds.has(target.id);

    if (hiddenByFilter || hiddenBySearch || hiddenByBookmark) {
      if (hiddenByFilter) {
        setFilter('all');
      }
      if (hiddenBySearch) {
        setSearchState((prev) => (prev.query === '' ? prev : { ...prev, query: '' }));
      }
      if (hiddenByBookmark) {
        setBookmarkState((prev) =>
          prev.scope === bookmarkScope && prev.bookmarkedOnly
            ? { ...prev, bookmarkedOnly: false }
            : prev,
        );
      }
      setPendingFocusId(focusQuestionRequest.id);
      return;
    }

    scrollAndFocusQuestion(
      cardRefs.current[focusQuestionRequest.id],
      answersButtonRefs.current[focusQuestionRequest.id],
    );
  }, [
    focusQuestionRequest,
    filter,
    normalizedQuery,
    bookmarkedOnly,
    activeBookmarkIds,
    bookmarkScope,
    sortedQuestions,
  ]);

  useEffect(() => {
    if (!pendingFocusId) return;
    scrollAndFocusQuestion(
      cardRefs.current[pendingFocusId],
      answersButtonRefs.current[pendingFocusId],
    );
    setPendingFocusId(null);
  }, [pendingFocusId]);

  async function handleVote(questionId: string, vote: boolean): Promise<void> {
    if (votingIdsRef.current.has(questionId)) return;
    votingIdsRef.current.add(questionId);
    setVotingIds(new Set(votingIdsRef.current));
    try {
      await onVoteQuestion(questionId, vote);
    } finally {
      votingIdsRef.current.delete(questionId);
      setVotingIds(new Set(votingIdsRef.current));
    }
  }

  const emptyMessage =
    sortedQuestions.length === 0
      ? 'No questions yet.'
      : normalizedQuery === ''
        ? filter === 'open'
          ? 'No open questions.'
          : 'No resolved questions yet.'
        : searchedQuestions.length === 0
          ? 'No matching questions in this room.'
          : filter === 'open'
            ? 'No matching open questions.'
            : 'No matching resolved questions.';

  const bookmarkedEmptyMessage =
    activeBookmarkIds.size === 0
      ? 'No bookmarked questions yet. Bookmark a question to return to it during this room session.'
      : normalizedQuery !== ''
        ? 'No bookmarked questions match this search.'
        : filter === 'open'
          ? 'No open bookmarked questions.'
          : 'No resolved bookmarked questions.';

  return (
    <section
      aria-label="Questions"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-1"
    >
      <div ref={listRef} tabIndex={-1} className="flex-1 min-h-0 overflow-y-auto p-4 focus:outline-none">
        {!isLurking && (
          <AskForm
            selfName={selfName}
            isAnonymous={askAnonymous}
            onAnonymousChange={onAskAnonymousChange}
            onAsk={onAskQuestion}
          />
        )}

        <div className="py-3 border-b border-line space-y-3">
          <QuestionSearch
            value={searchQuery}
            onChange={handleSearchChange}
            resultSummary={
              normalizedQuery !== ''
                ? `${searchedQuestions.length} matching ${searchedQuestions.length === 1 ? 'question' : 'questions'}`
                : undefined
            }
          />
          <div
            role="group"
            aria-label="Filter questions"
            className="flex flex-wrap items-center gap-1 rounded-2xl bg-surface-2 p-1"
          >
            {filterOptions.map((option) => {
              const isActive = filter === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setFilter(option.key)}
                  className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl px-2 py-2 text-sm font-bold whitespace-nowrap transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] ${
                    isActive
                      ? 'bg-surface-3 text-fg enabled:hover:bg-surface-3-hover enabled:active:bg-surface-3-active'
                      : 'text-fg-muted enabled:hover:text-fg enabled:hover:bg-surface-2-hover enabled:active:bg-surface-1'
                  }`}
                >
                  <span>{option.label}</span>{' '}
                  <span
                    className={`inline-flex items-center justify-center rounded-full px-2 h-6 text-xs font-normal tabular-nums ${
                      isActive
                        ? 'bg-primary-tint text-primary'
                        : 'bg-surface-1 text-fg-muted'
                    }`}
                  >
                    {option.count}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="space-y-2">
            <button
              ref={bookmarkedToggleRef}
              type="button"
              aria-pressed={bookmarkedOnly}
              onClick={handleToggleBookmarkedOnly}
              className={`inline-flex w-full min-h-11 flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-bold transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] ${
                bookmarkedOnly
                  ? 'bg-primary-tint text-primary enabled:hover:bg-primary-tint-hover enabled:active:bg-primary-tint-active'
                  : 'bg-surface-2 border border-control text-fg enabled:hover:bg-surface-2-hover enabled:hover:border-fg-muted enabled:active:bg-surface-2-active'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Bookmark
                  size={16}
                  aria-hidden="true"
                  fill={bookmarkedOnly ? 'currentColor' : 'none'}
                />
                <span>Bookmarked</span>
              </span>{' '}
              <span
                className={`inline-flex items-center justify-center rounded-full px-2 h-6 text-xs font-normal tabular-nums ${
                  bookmarkedOnly
                    ? 'bg-surface-1 text-primary'
                    : 'bg-surface-1 text-fg-muted'
                }`}
              >
                {activeBookmarkIds.size}
              </span>
            </button>
            <p className="text-xs text-fg-muted">
              Private bookmarks stay only for this room session.
            </p>
          </div>
        </div>

        {visibleQuestions.length === 0 ? (
          bookmarkedOnly ? (
            <div className="py-4 space-y-3">
              <p className="text-sm text-fg-muted">{bookmarkedEmptyMessage}</p>
              <Button
                ref={showAllButtonRef}
                type="button"
                variant="secondary"
                onClick={handleShowAllQuestions}
              >
                Show all questions
              </Button>
            </div>
          ) : (
            <p className="text-sm text-fg-muted py-4">{emptyMessage}</p>
          )
        ) : (
          <div className="divide-y divide-line">
            {visibleQuestions.map((question) => {
              const isOwn = askedIds.includes(question.id);
              const hasVoted = votedIds.includes(question.id);
              const { answers, loadedCount } = answersOf(
                question.id,
                messages,
                question.acceptedAnswer,
              );
              const pendingAnswers = outbox.filter(
                (item) => item.questionId === question.id && !item.hidden,
              );

              return (
                <QuestionCard
                  key={question.id}
                  question={question}
                  isOwn={isOwn}
                  hasVoted={hasVoted}
                  canVoteQuestion={canVote(question.id, askedIds, isLurking)}
                  canAcceptAnswer={canAccept(question.id, askedIds, canControl, isLurking)}
                  isLurking={isLurking}
                  isLive={isLive}
                  chatLocked={chatLocked}
                  isExpanded={expandedIds.includes(question.id)}
                  isVoting={votingIds.has(question.id)}
                  answers={answers}
                  loadedCount={loadedCount}
                  pendingAnswers={pendingAnswers}
                  hasOlder={hasOlder}
                  olderStatus={olderStatus}
                  onLoadOlderMessages={onLoadOlderMessages}
                  onToggleExpand={onToggleExpand}
                  onVote={(id, vote) => void handleVote(id, vote)}
                  onAcceptAnswer={(qId, msgId) => void onAcceptAnswer(qId, msgId)}
                  onSendAnswer={onSendAnswer}
                  answerDraft={activeDrafts[question.id] ?? ''}
                  onAnswerDraftChange={(value) => handleAnswerDraftChange(question.id, value)}
                  onRetryMessage={onRetryMessage}
                  onDeleteMessage={onDeleteMessage}
                  cardRef={(el) => {
                    cardRefs.current[question.id] = el;
                  }}
                  answersButtonRef={(el) => {
                    answersButtonRefs.current[question.id] = el;
                  }}
                  isBookmarked={activeBookmarkIds.has(question.id)}
                  onToggleBookmark={handleToggleBookmark}
                  bookmarkButtonRef={(el) => {
                    bookmarkButtonRefs.current[question.id] = el;
                  }}
                  myRole={myRole}
                  currentUserId={currentUserId}
                  mentionCandidates={mentionCandidates}
                  onQuestionAction={onQuestionAction}
                  onMessageAction={onMessageAction}
                  onPinAnswer={onPinAnswer}
                />
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
