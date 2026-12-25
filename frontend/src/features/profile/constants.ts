import {
  Activity,
  BrainCircuit,
  Clock,
  MessageSquare,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface EditProfileForm {
  displayName: string;
  username: string;
  headline: string;
  bio: string;
}

export const ACTIVITY_ICONS: Record<string, LucideIcon> = {
  room_join: Users,
  message_sent: MessageSquare,
  achievement_earned: Trophy,
  room_created: BrainCircuit,
  session_studied: Clock,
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
