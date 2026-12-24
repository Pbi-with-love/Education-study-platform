export type CategoryBadgeVariant = 'primary' | 'accent' | 'neutral';

export const CATEGORY_BADGE_VARIANTS: Record<string, CategoryBadgeVariant> = {
  programming: 'primary',
  engineering: 'accent',
};

export function getCategoryBadgeVariant(category?: string | null): CategoryBadgeVariant {
  if (!category) return 'neutral';
  return CATEGORY_BADGE_VARIANTS[category] ?? 'neutral';
}
