import {
  Activity,
  BrainCircuit,
  MessageSquare,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface VirtualDeskItem {
  emoji: string;
  label: string;
  required: number;
  description: string;
}

export interface EditProfileForm {
  displayName: string;
  username: string;
  headline: string;
  bio: string;
}

export const RARITY_COLORS: Record<string, string> = {
  common: 'border-white/20 bg-white/5 text-white/70',
  rare: 'border-blue-500/40 bg-blue-500/10 text-blue-300',
  epic: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
  legendary: 'border-yellow-500/40 bg-yellow-500/10 text-yellow-300',
};

export const RARITY_BADGE: Record<string, string> = {
  common: 'bg-white/10 text-fg-muted',
  rare: 'bg-blue-500/20 text-blue-300',
  epic: 'bg-purple-500/20 text-purple-300',
  legendary: 'bg-yellow-500/20 text-yellow-300',
};

export const CATEGORY_COLORS: Record<string, string> = {
  programming: 'bg-blue-500/20 text-blue-300',
  engineering: 'bg-purple-500/20 text-purple-300',
  'data-science': 'bg-cyan-500/20 text-cyan-300',
  default: 'bg-white/10 text-fg-muted',
};

export const VIRTUAL_DESK_ITEMS: readonly VirtualDeskItem[] = [
  { emoji: '📚', label: 'Bookshelf', required: 1, description: 'Earned your first achievement' },
  { emoji: '⚡', label: 'Energy Orb', required: 3, description: 'Unlocked 3 achievements' },
  { emoji: '🏆', label: 'Trophy', required: 5, description: 'Collected 5 achievements' },
  { emoji: '🌟', label: 'Star Fragment', required: 10, description: 'Mastered 10 achievements' },
];

export const ACTIVITY_ICONS: Record<string, LucideIcon> = {
  room_join: Users,
  message_sent: MessageSquare,
  achievement_earned: Trophy,
  room_created: BrainCircuit,
  default: Activity,
};

export function formatRelativeTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 1) return 'just now';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}
