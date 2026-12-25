import type { BoardAnswer, BoardQuestion } from '@nexus/contracts';

export type QuestionMenuActionId = 'withdraw' | 'report';

export interface QuestionMenuAction {
  id: QuestionMenuActionId;
  label: string;
  destructive: boolean;
  opensDialog: boolean;
}

export interface QuestionMenuResult {
  note: string | null;
  actions: QuestionMenuAction[];
}

export type AnswerMenuActionId = 'accept' | 'delete' | 'remove' | 'report';

export interface AnswerMenuAction {
  id: AnswerMenuActionId;
  label: string;
  destructive: boolean;
  opensDialog: boolean;
}

export interface TopicChoice {
  id: string;
  name: string;
}

export const BOARD_REPORT_PRIVACY_TEXT =
  'The admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves. When several people report a text, it is covered, and readers see it only after a click.';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/**
 * The ONLY place in features/board that reads `question.isMine`.
 * Menus are rendered for everyone so closed DOM never reveals ownership.
 */
export function questionMenu(question: Pick<BoardQuestion, 'isMine'>): QuestionMenuResult {
  if (question.isMine) {
    return {
      note: 'You asked this. Only you see this.',
      actions: [
        {
          id: 'withdraw',
          label: 'Withdraw question',
          destructive: true,
          opensDialog: true,
        },
      ],
    };
  }
  return {
    note: null,
    actions: [
      {
        id: 'report',
        label: 'Report',
        destructive: false,
        opensDialog: true,
      },
    ],
  };
}

/** Builds menu entries for a board answer from answer flags and whether the reader asked the question. */
export function answerMenu(
  answer: Pick<BoardAnswer, 'isMine' | 'isAccepted'>,
  questionIsMine: boolean,
): AnswerMenuAction[] {
  if (answer.isMine) {
    const actions: AnswerMenuAction[] = [];
    if (questionIsMine && !answer.isAccepted) {
      actions.push({
        id: 'accept',
        label: 'Accept answer',
        destructive: false,
        opensDialog: false,
      });
    }
    actions.push({
      id: 'delete',
      label: 'Delete my answer',
      destructive: true,
      opensDialog: true,
    });
    return actions;
  }

  if (questionIsMine) {
    const actions: AnswerMenuAction[] = [];
    if (!answer.isAccepted) {
      actions.push({
        id: 'accept',
        label: 'Accept answer',
        destructive: false,
        opensDialog: false,
      });
    }
    actions.push(
      {
        id: 'remove',
        label: 'Remove answer',
        destructive: true,
        opensDialog: true,
      },
      {
        id: 'report',
        label: 'Report',
        destructive: false,
        opensDialog: true,
      },
    );
    return actions;
  }

  return [
    {
      id: 'report',
      label: 'Report',
      destructive: false,
      opensDialog: true,
    },
  ];
}

export function menuForAnswer(
  answer: Pick<BoardAnswer, 'isMine' | 'isAccepted'>,
  question: Pick<BoardQuestion, 'isMine'>,
): AnswerMenuAction[] {
  return answerMenu(answer, question.isMine);
}

export function withdrawText(answerCount: number): string {
  if (answerCount === 0) {
    return 'This erases the question for everyone. The question in the room stays. You can put it on the board again.';
  }
  const answers = answerCount === 1 ? '1 answer' : `${answerCount} answers`;
  return `This erases the question and its ${answers} for everyone. The question in the room stays. You can put it on the board again.`;
}

export function answerCountText(answerCount: number): string {
  if (answerCount === 0) return 'No answers yet';
  return answerCount === 1 ? '1 answer' : `${answerCount} answers`;
}

export function topicChoices(
  topics: readonly TopicChoice[],
  suggestion: TopicChoice | null,
): TopicChoice[] {
  if (!suggestion) return [...topics];
  if (topics.some((t) => t.id === suggestion.id)) return [...topics];
  return [suggestion, ...topics];
}

export function uniqueById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
