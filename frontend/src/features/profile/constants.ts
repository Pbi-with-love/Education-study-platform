import {
  Activity,
  BrainCircuit,
  MessageSquare,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { SkillNode } from '@nexus/contracts';

export interface VirtualDeskItem {
  emoji: string;
  label: string;
  required: number;
  description: string;
}

export interface RadarLabelPoint {
  label: string;
  x: number;
  y: number;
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

export function buildRadarPoints(skills: SkillNode[]): {
  points: string;
  labelPoints: RadarLabelPoint[];
} {
  const labels =
    skills.length >= 5
      ? skills.slice(0, 5).map((s) => s.name.split(' ')[0].toUpperCase())
      : ['LOGIC', 'CREATIVITY', 'SPEED', 'SOCIAL', 'FOCUS'];

  const values =
    skills.length >= 5
      ? skills.slice(0, 5).map((s) => Math.min(100, s.proficiencyScore) / 100)
      : [0.6, 0.7, 0.5, 0.8, 0.65];

  const cx = 50;
  const cy = 50;
  const r = 38;
  const n = 5;

  const points = values.map((v, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    const x = cx + r * v * Math.cos(angle);
    const y = cy + r * v * Math.sin(angle);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const labelPoints = labels.map((label, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    const lx = cx + (r + 14) * Math.cos(angle);
    const ly = cy + (r + 14) * Math.sin(angle);
    return { label, x: lx, y: ly };
  });

  return { points: points.join(' '), labelPoints };
}
