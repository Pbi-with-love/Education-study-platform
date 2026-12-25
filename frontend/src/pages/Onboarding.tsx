import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Page, PageHeader } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  OnboardingForm,
  mergeTopicOptions,
  persistOnboarding,
  type OnboardingDraft,
} from '../features/onboarding';
import { LoadFailed } from '../features/progress';
import { errorText } from '../lib/errors';
import { allTopicsQueryOptions, onboardingQueryOptions } from '../services/queries';

export interface OnboardingProps {
  onDone: () => void;
}

/** Onboarding page for choosing study topics, level, and optional goal. */
export default function Onboarding({ onDone }: OnboardingProps) {
  const queryClient = useQueryClient();
  const topicsQuery = useQuery(allTopicsQueryOptions);
  const onboardingQuery = useQuery(onboardingQueryOptions);

  const [isSaving, setIsSaving] = useState(false);
  const [isSkipping, setIsSkipping] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const mergedTopics = useMemo(
    () => mergeTopicOptions(topicsQuery.data?.topics, onboardingQuery.data?.onboarding.topics),
    [topicsQuery.data, onboardingQuery.data],
  );

  async function handleSave(draft: OnboardingDraft): Promise<void> {
    if (isSaving || isSkipping || !draft.level) return;
    setIsSaving(true);
    setErrorMessage('');
    try {
      await persistOnboarding(queryClient, {
        topicIds: draft.topicIds,
        level: draft.level,
        goal: draft.goal || undefined,
      });
      onDone();
    } catch (error) {
      setErrorMessage(errorText(error));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSkip(): Promise<void> {
    if (isSaving || isSkipping) return;
    setIsSkipping(true);
    setErrorMessage('');
    try {
      await persistOnboarding(queryClient, { skip: true });
    } catch {
      // Navigate away even if skip fails so the user is not blocked.
    } finally {
      setIsSkipping(false);
      onDone();
    }
  }

  const onboardingData = onboardingQuery.data?.onboarding;
  const topicsFailed = topicsQuery.data === undefined && topicsQuery.isFetched;
  const onboardingFailed = onboardingData === undefined && onboardingQuery.isFetched;

  const initial: OnboardingDraft | null = onboardingData
    ? {
        topicIds: onboardingData.topics.map((topic) => topic.id),
        level: onboardingData.level,
        goal: onboardingData.goal ?? '',
      }
    : null;

  return (
    <Page>
      <PageHeader
        title="What do you study?"
        description="We put matching rooms first. You can change this later in Settings."
      />

      <section>
        {topicsFailed ? (
          <div className="max-w-2xl space-y-4">
            <LoadFailed
              message={errorText(topicsQuery.error)}
              onRetry={() => void topicsQuery.refetch()}
              isRetrying={topicsQuery.isFetching}
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() => void handleSkip()}
              disabled={isSaving || isSkipping}
            >
              Skip for now
            </Button>
          </div>
        ) : onboardingFailed ? (
          <div className="max-w-2xl space-y-4">
            <LoadFailed
              message={errorText(onboardingQuery.error)}
              onRetry={() => void onboardingQuery.refetch()}
              isRetrying={onboardingQuery.isFetching}
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() => void handleSkip()}
              disabled={isSaving || isSkipping}
            >
              Skip for now
            </Button>
          </div>
        ) : (
          <Card className="max-w-2xl">
            {initial ? (
              <OnboardingForm
                topics={mergedTopics}
                initial={initial}
                isSaving={isSaving}
                isSkipping={isSkipping}
                errorMessage={errorMessage}
                onSave={(draft) => void handleSave(draft)}
                onSkip={() => void handleSkip()}
              />
            ) : (
              <div className="space-y-6">
                <div aria-hidden="true" className="flex flex-wrap gap-2">
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="bg-surface-3 rounded-xl h-11 w-28" />
                  ))}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void handleSkip()}
                  disabled={isSaving || isSkipping}
                >
                  Skip for now
                </Button>
              </div>
            )}
          </Card>
        )}
      </section>
    </Page>
  );
}
