import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { Page, PageHeader } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { NotificationSettings } from '../features/notifications';
import {
  OnboardingForm,
  mergeTopicOptions,
  persistOnboarding,
  type OnboardingDraft,
} from '../features/onboarding';
import { LoadFailed } from '../features/progress';
import { DataSection, DeleteAccountDialog } from '../features/settings';
import { SharingSettings } from '../features/social';
import { errorText } from '../lib/errors';
import { exportData } from '../services/accountService';
import { topicsQueryOptions, onboardingQueryOptions } from '../services/queries';

export interface SettingsProps {
  onDeleteAccount?: (password: string) => Promise<void>;
}

const PLACEHOLDER_CHIPS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];

/** Account settings page for study preferences, time zone, data export, and account deletion. */
export default function Settings({ onDeleteAccount }: SettingsProps) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const onboardingQuery = useQuery(onboardingQueryOptions);
  const topicsQuery = useQuery(topicsQueryOptions);

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedStatus, setSavedStatus] = useState('');

  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const exportAbortRef = useRef<AbortController | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  function mapDeleteError(error: unknown): { field?: string; form?: string } {
    const code =
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof (error as { code?: unknown }).code === 'string'
        ? (error as { code: string }).code
        : undefined;
    if (code === 'WRONG_PASSWORD') {
      return { field: errorText(error) };
    }
    return {
      form: errorText(error, {
        RATE_LIMITED: 'Too many tries. Wait 15 minutes and try again.',
      }),
    };
  }

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
    };
  }, []);

  // The sections above grow while they load: scroll again until nothing is loading any more.
  const fetching = useIsFetching();
  const settledHashRef = useRef('');
  useEffect(() => {
    if (location.hash !== '#notifications' && location.hash !== '#sharing') return;
    if (settledHashRef.current === location.hash) return;
    if (queryClient.isFetching() === 0) settledHashRef.current = location.hash;
    const section = document.getElementById(location.hash.slice(1));
    if (section && typeof section.scrollIntoView === 'function') {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  }, [location.hash, fetching, queryClient]);

  const mergedTopics = useMemo(
    () => mergeTopicOptions(topicsQuery.data?.topics, onboardingQuery.data?.onboarding.topics),
    [topicsQuery.data, onboardingQuery.data],
  );

  const onboardingData = onboardingQuery.data?.onboarding;
  const onboardingFailed = onboardingQuery.data === undefined && onboardingQuery.isFetched;
  const topicsFailed = topicsQuery.data === undefined && topicsQuery.isFetched;

  const initialDraft: OnboardingDraft | null = onboardingData
    ? {
        topicIds: onboardingData.topics.map((topic) => topic.id),
        level: onboardingData.level,
        goal: onboardingData.goal ?? '',
      }
    : null;

  async function handleSave(draft: OnboardingDraft): Promise<void> {
    if (isSaving || !draft.level) return;
    setIsSaving(true);
    setSaveError('');
    setSavedStatus('');
    try {
      await persistOnboarding(queryClient, {
        topicIds: draft.topicIds,
        level: draft.level,
        goal: draft.goal || undefined,
      });
      setSavedStatus('Saved.');
    } catch (error) {
      setSaveError(errorText(error));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDownload(): Promise<void> {
    if (isExporting) return;
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setIsExporting(true);
    setExportError('');
    try {
      const data = await exportData(controller.signal);
      if (controller.signal.aborted) return;
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = 'nexus-data.json';
        link.click();
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
        return;
      }
      setExportError(errorText(error));
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setIsExporting(false);
      }
    }
  }

  function retryPreferences(): void {
    if (onboardingFailed) void onboardingQuery.refetch();
    if (topicsFailed) void topicsQuery.refetch();
  }

  return (
    <Page>
      <PageHeader
        title="Settings"
        description="Your study preferences, your data and your account."
      />

      <div className="space-y-8 md:space-y-12">
        <section className="grid grid-cols-1 lg:grid-cols-[352px_1fr] gap-4 lg:gap-6 items-start">
          <div>
            <h3 className="text-xl font-display font-bold text-fg">Study preferences</h3>
            <p className="text-sm text-fg-muted mt-1 max-w-prose">
              We use this to put matching rooms first.
            </p>
          </div>
          {onboardingFailed || topicsFailed ? (
            <LoadFailed
              message={errorText(onboardingFailed ? onboardingQuery.error : topicsQuery.error)}
              onRetry={retryPreferences}
              isRetrying={onboardingQuery.isFetching || topicsQuery.isFetching}
            />
          ) : !initialDraft ? (
            <Card>
              <div aria-hidden="true" className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {PLACEHOLDER_CHIPS.map((key) => (
                    <div key={key} className="bg-surface-3 rounded-xl h-11 w-28" />
                  ))}
                </div>
                <div className="h-12 rounded-xl bg-surface-3" />
              </div>
            </Card>
          ) : (
            <Card>
              <OnboardingForm
                topics={mergedTopics}
                initial={initialDraft}
                isSaving={isSaving}
                errorMessage={saveError}
                statusMessage={savedStatus}
                onSave={(draft) => void handleSave(draft)}
                onChange={() => setSavedStatus('')}
              />
            </Card>
          )}
        </section>

        <section className="grid grid-cols-1 lg:grid-cols-[352px_1fr] gap-4 lg:gap-6 items-start">
          <div>
            <h3 className="text-xl font-display font-bold text-fg">Time zone</h3>
            <p className="text-sm text-fg-muted mt-1 max-w-prose">
              It decides when your day starts and ends.
            </p>
          </div>
          {onboardingFailed ? (
            <LoadFailed
              message={errorText(onboardingQuery.error)}
              onRetry={() => void onboardingQuery.refetch()}
              isRetrying={onboardingQuery.isFetching}
            />
          ) : (
            <Card>
              {onboardingData === undefined ? (
                <div aria-hidden="true" className="h-5 w-48 rounded-full bg-surface-3" />
              ) : (
                <p className="text-sm text-fg">
                  {`Your days are counted in ${onboardingData.timeZone || 'UTC'}.`}
                </p>
              )}
            </Card>
          )}
        </section>

        <NotificationSettings />

        <SharingSettings />

        <section className="grid grid-cols-1 lg:grid-cols-[352px_1fr] gap-4 lg:gap-6 items-start">
          <div>
            <h3 className="text-xl font-display font-bold text-fg">Your data</h3>
            <p className="text-sm text-fg-muted mt-1 max-w-prose">
              Everything we store about you, as one file.
            </p>
          </div>
          <DataSection
            isBusy={isExporting}
            errorMessage={exportError}
            onDownload={() => void handleDownload()}
          />
        </section>

        <section className="grid grid-cols-1 lg:grid-cols-[352px_1fr] gap-4 lg:gap-6 items-start">
          <div>
            <h3 className="text-xl font-display font-bold text-fg">Delete account</h3>
            <p className="text-sm text-fg-muted mt-1 max-w-prose">This cannot be undone.</p>
          </div>
          <Card>
            <Button
              type="button"
              variant="destructive"
              onClick={() => setDeleteOpen(true)}
            >
              Delete account...
            </Button>
          </Card>
        </section>
      </div>

      <DeleteAccountDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDelete={async (password) => {
          if (onDeleteAccount) {
            await onDeleteAccount(password);
          }
        }}
        errorFor={mapDeleteError}
      />
    </Page>
  );
}
