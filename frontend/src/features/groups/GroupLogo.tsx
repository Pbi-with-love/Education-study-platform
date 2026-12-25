import React from 'react';
import {
  BookOpen,
  Brain,
  Calculator,
  Code,
  Coffee,
  FlaskConical,
  Globe,
  Leaf,
  Music,
  Puzzle,
  Rocket,
  Star,
  type LucideIcon,
} from 'lucide-react';
import type { GroupColor, GroupIcon } from '@nexus/contracts';

export const GROUP_ICONS: Record<GroupIcon, { name: string; Icon: LucideIcon }> = {
  book: { name: 'Book', Icon: BookOpen },
  code: { name: 'Code', Icon: Code },
  brain: { name: 'Brain', Icon: Brain },
  rocket: { name: 'Rocket', Icon: Rocket },
  flask: { name: 'Flask', Icon: FlaskConical },
  calculator: { name: 'Calculator', Icon: Calculator },
  globe: { name: 'Globe', Icon: Globe },
  leaf: { name: 'Leaf', Icon: Leaf },
  music: { name: 'Music', Icon: Music },
  puzzle: { name: 'Puzzle', Icon: Puzzle },
  star: { name: 'Star', Icon: Star },
  coffee: { name: 'Coffee', Icon: Coffee },
};

// Quiet tiles mixed from the style guide's tokens; used only inside the logo.
export const GROUP_COLORS: Record<GroupColor, { name: string; ink: string }> = {
  lilac: { name: 'Lilac', ink: 'color-mix(in oklab, var(--color-info) 60%, var(--color-danger))' },
  blue: { name: 'Blue', ink: 'var(--color-info)' },
  green: { name: 'Green', ink: 'color-mix(in oklab, var(--color-success) 55%, var(--color-warning))' },
  amber: { name: 'Amber', ink: 'var(--color-warning)' },
  red: { name: 'Red', ink: 'var(--color-danger)' },
  pink: { name: 'Pink', ink: 'color-mix(in oklab, var(--color-danger) 45%, var(--color-fg))' },
  teal: { name: 'Teal', ink: 'var(--color-accent)' },
  gray: { name: 'Gray', ink: 'var(--color-fg-muted)' },
};

export function tileColor(color: GroupColor): string {
  return `color-mix(in oklab, ${GROUP_COLORS[color].ink} 20%, var(--color-surface-1))`;
}

const SIZES = { sm: { tile: 'size-10', icon: 20 }, md: { tile: 'size-12', icon: 24 }, lg: { tile: 'size-14', icon: 28 } };

export const GroupLogo: React.FC<{
  icon: GroupIcon;
  color: GroupColor;
  size?: keyof typeof SIZES;
  className?: string;
}> = ({ icon, color, size = 'md', className = '' }) => {
  const { Icon } = GROUP_ICONS[icon];
  return (
    <span
      aria-hidden="true"
      data-logo={color}
      className={`inline-flex shrink-0 items-center justify-center rounded-xl ${SIZES[size].tile} ${className}`}
      style={{ color: GROUP_COLORS[color].ink, backgroundColor: tileColor(color) }}
    >
      <Icon size={SIZES[size].icon} />
    </span>
  );
};
