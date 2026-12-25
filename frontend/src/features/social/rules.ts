import type {
  Buddies,
  Buddy,
  DayPart,
  FeedItem,
  Person,
  PublicNote,
  SocialProfile,
} from '@nexus/contracts';
import { formatMinutes } from '../progress';

export interface FeedPostCard {
  id: string;
  title: string;
  excerpt: string;
  author: Person;
  publishedAt: string;
  editedAt: string | null;
  helpfulCount: number;
  isCovered: boolean;
}

export type SocialFeedItem =
  | FeedItem
  | {
      id: string;
      at: string;
      person: Person;
      kind: 'notes';
      note: null;
      post: FeedPostCard;
    };

export type PersonActionResult =
  | { kind: 'me'; text: string }
  | { kind: 'following'; text: string }
  | { kind: 'can_follow'; text: null }
  | { kind: 'cannot_follow'; text: string };

/** Pick the primary action state for a person's profile from contract flags. */
export function personAction(profile: SocialProfile): PersonActionResult {
  if (profile.isMe) {
    return {
      kind: 'me',
      text: 'This is your page. Everyone with an account can open it. They see your name, username and picture, and the two numbers while you share something.',
    };
  }
  if (profile.isFollowing) {
    return {
      kind: 'following',
      text: `You follow ${profile.person.displayName}.`,
    };
  }
  if (profile.canFollow) {
    return { kind: 'can_follow', text: null };
  }
  return {
    kind: 'cannot_follow',
    text: "You can't follow this person right now.",
  };
}

export type MenuForResult =
  | { kind: 'none' }
  | { kind: 'removed'; text: string; allowLabel: string }
  | { kind: 'menu'; action: 'remove'; label: string }
  | { kind: 'menu'; action: 'block'; label: string };

/** Pick the follower-management menu state for a person's profile. */
export function menuFor(profile: SocialProfile): MenuForResult {
  if (profile.isMe) {
    return { kind: 'none' };
  }
  if (profile.isRemoved) {
    return {
      kind: 'removed',
      text: `You don't let ${profile.person.displayName} follow you.`,
      allowLabel: 'Allow again',
    };
  }
  if (profile.followsMe) {
    return {
      kind: 'menu',
      action: 'remove',
      label: 'Remove from my followers',
    };
  }
  return {
    kind: 'menu',
    action: 'block',
    label: "Don't let them follow me",
  };
}

export type FeedTextResult =
  | { kind: 'sessions'; headline: string; topicLine: string | null }
  | { kind: 'goals'; headline: string }
  | { kind: 'achievements'; headline: string; rarity: string }
  | { kind: 'notes_note'; headline: string; note: PublicNote }
  | { kind: 'notes_post'; headline: string; post: FeedPostCard };

/** Format a social feed item into display copy, returning null for unknown or empty items. */
export function feedText(item: SocialFeedItem): FeedTextResult | null {
  const name = item.person.displayName;
  switch (item.kind) {
    case 'sessions': {
      const study = formatMinutes(item.studyMinutes);
      const headline =
        item.focusMinutes > 0
          ? `${name} studied for ${study}, ${formatMinutes(item.focusMinutes)} of it focused.`
          : `${name} studied for ${study}.`;
      return {
        kind: 'sessions',
        headline,
        topicLine: item.topic ? `Topic: ${item.topic.name}` : null,
      };
    }
    case 'goals':
      return {
        kind: 'goals',
        headline: `${name} reached ${item.count} ${item.count === 1 ? 'goal' : 'goals'} in a session.`,
      };
    case 'achievements':
      return {
        kind: 'achievements',
        headline: `${name} earned ${item.name}.`,
        rarity: item.rarity,
      };
    case 'notes':
      if (item.note) {
        return {
          kind: 'notes_note',
          headline: `${name} pinned a note.`,
          note: item.note,
        };
      }
      if (item.post) {
        return {
          kind: 'notes_post',
          headline: `${name} published a post.`,
          post: item.post,
        };
      }
      return null;
    default:
      return null;
  }
}

const DAY_PART_PHRASES: Record<DayPart, string> = {
  morning: 'in the morning',
  afternoon: 'in the afternoon',
  evening: 'in the evening',
  night: 'at night',
};

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Build plain-language sentences describing what a suggested buddy has in common. */
export function reasonTexts(buddy: Pick<Buddy, 'topics' | 'level' | 'dayPart'>): string[] {
  const lines: string[] = [];
  if (buddy.topics.length > 0) {
    lines.push(`You both study ${joinList(buddy.topics.map((topic) => topic.name))}.`);
  }
  if (buddy.level) {
    lines.push(`You are both at ${buddy.level} level.`);
  }
  if (buddy.dayPart) {
    lines.push(`You both usually study ${DAY_PART_PHRASES[buddy.dayPart]}.`);
  }
  return lines;
}

export interface EmptySuggestionsResult {
  text: string;
  actionLabel: string | null;
  actionTo: string | null;
  nextLine: string | null;
}

export function formatDateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function nextSuggestionsLine(nextAt: string | null): string | null {
  return nextAt ? `New suggestions from ${formatDateLabel(nextAt)}.` : null;
}

/** Map empty-suggestions contract reason and nextAt timestamp to honest empty-state copy. */
export function emptySuggestions(
  reason: Exclude<Buddies['reason'], null> | null,
  nextAt: string | null,
): EmptySuggestionsResult {
  switch (reason) {
    case 'off':
      return {
        text: 'Suggestions are off. Switch them on to find people who study the same.',
        actionLabel: 'What I share',
        actionTo: '/settings#sharing',
        nextLine: null,
      };
    case 'not_sharing':
      return {
        text: 'Share at least one thing first. Otherwise nobody you are suggested to could follow you.',
        actionLabel: 'What I share',
        actionTo: '/settings#sharing',
        nextLine: null,
      };
    case 'no_topics':
      return {
        text: 'Choose what you study first. Suggestions are people with the same topics.',
        actionLabel: 'Choose topics',
        actionTo: '/settings',
        nextLine: null,
      };
    case 'none':
    default:
      return {
        text: 'Nobody to suggest right now.',
        actionLabel: null,
        actionTo: null,
        nextLine: nextSuggestionsLine(nextAt),
      };
  }
}

/** The question before someone is removed or kept from following. */
export function removeWarning(name: string): string {
  return `${name} can't follow you until you allow it again, and no longer gets what you share in their feed. They are not told. Public notes and posts stay readable for everyone.`;
}
