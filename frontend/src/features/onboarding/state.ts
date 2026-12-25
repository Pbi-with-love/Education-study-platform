export const MAX_TOPICS = 5;
export const GOAL_MAX = 300;

export type StudyLevel = 'beginner' | 'intermediate' | 'advanced';

export interface OnboardingDraft {
  topicIds: string[];
  level: StudyLevel | null;
  goal: string;
}

export function goalLength(goal: string): number {
  return [...goal].length;
}

export function canSave(answer: OnboardingDraft): boolean {
  return (
    answer.topicIds.length >= 1 &&
    answer.topicIds.length <= MAX_TOPICS &&
    answer.level !== null &&
    goalLength(answer.goal) <= GOAL_MAX
  );
}

export interface TopicOption {
  id: string;
  slug: string;
  name: string;
}

export function mergeTopicOptions(
  allTopics: readonly TopicOption[] | undefined,
  savedTopics: readonly TopicOption[] | undefined,
): readonly TopicOption[] | null {
  if (!allTopics) return null;
  const base = allTopics.map((topic) => ({
    id: topic.id,
    slug: topic.slug,
    name: topic.name,
  }));
  const seen = new Set(base.map((topic) => topic.id));
  const extra = (savedTopics ?? []).filter((topic) => !seen.has(topic.id));
  return extra.length > 0 ? [...base, ...extra] : base;
}

export function afterRegister(target: string): { to: string; state?: { from: string } } {
  if (target.startsWith('/rooms/') || target.startsWith('/groups/')) {
    return { to: target };
  }
  const from = target === '/onboarding' ? '/explore' : target;
  return { to: '/onboarding', state: { from } };
}
