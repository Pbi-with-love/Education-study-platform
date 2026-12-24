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

export type CategoryBadgeVariant = 'primary' | 'accent' | 'neutral';
export type RarityBadgeVariant = 'neutral' | 'accent' | 'primary' | 'warning';

export function getCategoryBadgeVariant(category?: string | null): CategoryBadgeVariant {
  if (category === 'programming') return 'primary';
  if (category === 'engineering') return 'accent';
  return 'neutral';
}

export function getRarityBadgeVariant(rarity?: string | null): RarityBadgeVariant {
  if (rarity === 'rare') return 'accent';
  if (rarity === 'epic') return 'primary';
  if (rarity === 'legendary') return 'warning';
  return 'neutral';
}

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
