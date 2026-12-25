import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, BrainCircuit, Trophy } from 'lucide-react';
import type { AuthUser, UpdateProfilePayload, UserProfileResponse } from '@nexus/contracts';
import { Page, PageHeader } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  AchievementsSection,
  ActivityFeedSection,
  EditProfileModal,
  ProfileCard,
  VirtualDesk,
  type EditProfileForm,
} from '../features/profile';
import { LoadFailed, TopicMinutes, counted, formatMinutes } from '../features/progress';
import { errorText } from '../lib/errors';
import {
  userAchievementsQueryOptions,
  userFeedQueryOptions,
  userMetricsQueryOptions,
  userProfileQueryOptions,
  userSkillTreeQueryOptions,
} from '../services/queries';
import { updateUserProfile } from '../services/userService';

interface ProfileProps {
  currentUser: AuthUser | null;
  onOpenSummary?: (sessionId: string) => void;
  onOpenSettings?: () => void;
  onOpenNotes?: () => void;
  onOpenAdmin?: () => void;
  onOpenPeople?: () => void;
}

const EMPTY_FORM: EditProfileForm = {
  displayName: '',
  username: '',
  headline: '',
  bio: '',
};

const DESK_PLACEHOLDERS = ['first', 'second', 'third', 'fourth'];

type QueryState = 'loading' | 'failed' | 'ready';

function queryState(data: unknown, isFetched: boolean): QueryState {
  if (data !== undefined) return 'ready';
  return isFetched ? 'failed' : 'loading';
}

const Profile: React.FC<ProfileProps> = ({
  currentUser,
  onOpenSummary,
  onOpenSettings,
  onOpenNotes,
  onOpenAdmin,
  onOpenPeople,
}) => {
  const queryClient = useQueryClient();

  const profileQuery = useQuery(userProfileQueryOptions);
  const metricsQuery = useQuery(userMetricsQueryOptions);
  const skillsQuery = useQuery(userSkillTreeQueryOptions);
  const achievementsQuery = useQuery(userAchievementsQueryOptions);
  const feedQuery = useQuery(userFeedQueryOptions);

  const isAnyPending = [
    profileQuery,
    metricsQuery,
    skillsQuery,
    achievementsQuery,
    feedQuery,
  ].some((q) => !q.isFetched && q.data === undefined);

  const profile = profileQuery.data?.user ?? null;
  const metrics = metricsQuery.data ?? null;
  const skills = skillsQuery.data?.skills ?? null;
  const achievements = achievementsQuery.data?.achievements ?? null;
  const feed = feedQuery.data?.feed ?? null;

  const profileFailed = queryState(profileQuery.data, profileQuery.isFetched) === 'failed';
  const metricsState = queryState(metricsQuery.data, metricsQuery.isFetched);
  const skillsFailed = queryState(skillsQuery.data, skillsQuery.isFetched) === 'failed';
  const achievementsState = queryState(achievementsQuery.data, achievementsQuery.isFetched);
  const achievementsFailed = achievementsState === 'failed';
  const feedFailed = queryState(feedQuery.data, feedQuery.isFetched) === 'failed';

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditProfileForm>(EMPTY_FORM);
  const [initialEditForm, setInitialEditForm] = useState<EditProfileForm>(EMPTY_FORM);
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  async function handleSaveProfile(): Promise<void> {
    setEditSaving(true);
    setEditError('');
    try {
      const diff: UpdateProfilePayload = {};
      if (editForm.displayName !== initialEditForm.displayName) diff.displayName = editForm.displayName;
      if (editForm.username !== initialEditForm.username) diff.username = editForm.username;
      if (editForm.headline !== initialEditForm.headline) diff.headline = editForm.headline;
      if (editForm.bio !== initialEditForm.bio) diff.bio = editForm.bio;
      const result = await updateUserProfile(diff);
      let hadPrev = false;
      queryClient.setQueryData<UserProfileResponse>(userProfileQueryOptions.queryKey, (prev) => {
        if (!prev) return undefined;
        hadPrev = true;
        return {
          ...prev,
          user: {
            ...prev.user,
            displayName: result.user?.displayName ?? prev.user.displayName,
            username: result.user?.username ?? prev.user.username,
            headline: result.user?.headline ?? prev.user.headline,
            bio: result.user?.bio ?? prev.user.bio,
            avatarUrl: result.user?.avatarUrl ?? prev.user.avatarUrl,
          },
        };
      });
      if (!hadPrev) {
        await queryClient.invalidateQueries({ queryKey: ['me', 'profile'] });
      }
      setEditOpen(false);
    } catch (err) {
      setEditError(errorText(err));
    } finally {
      setEditSaving(false);
    }
  }

  const displayName =
    profile?.displayName ||
    profile?.username ||
    currentUser?.displayName ||
    currentUser?.username ||
    'Nexus User';
  const avatarSeed = profile?.id || currentUser?.id || 'user';
  const avatarUrl =
    profile?.avatarUrl ||
    currentUser?.avatarUrl ||
    `https://api.dicebear.com/7.x/avataaars/svg?seed=${avatarSeed}`;

  return (
    <Page>
      <div role="status" className="sr-only">
        {isAnyPending ? 'Loading your progress.' : ''}
      </div>

      <PageHeader
        title="Profile"
        description="Your learner identity, skills, and recent activity."
      />

      <section className="grid grid-cols-1 lg:grid-cols-[352px_1fr] gap-6 items-start">
        <div className="space-y-6">
          {profileFailed ? (
            <LoadFailed
              message={errorText(profileQuery.error)}
              onRetry={() => void profileQuery.refetch()}
              isRetrying={profileQuery.isFetching}
            />
          ) : (
            <ProfileCard
              displayName={displayName}
              avatarUrl={avatarUrl}
              headline={profile?.headline ?? currentUser?.headline}
              bio={profile?.bio}
              streak={{
                state: metricsState,
                value: metrics ? counted(metrics.currentStreak, 'day') : undefined,
              }}
              studyTime={{
                state: metricsState,
                value: metrics ? formatMinutes(metrics.totalMinutes) : undefined,
              }}
              achievements={{
                state: achievementsState,
                value: achievements ? String(achievements.length) : undefined,
              }}
              onRetryMetrics={
                metricsState === 'failed' ? () => void metricsQuery.refetch() : undefined
              }
              isRetryingMetrics={metricsQuery.isFetching}
              onEditClick={
                profile
                  ? () => {
                      const nextForm: EditProfileForm = {
                        displayName: profile.displayName || '',
                        username: profile.username || '',
                        headline: profile.headline || '',
                        bio: profile.bio || '',
                      };
                      setEditForm(nextForm);
                      setInitialEditForm(nextForm);
                      setEditError('');
                      setEditOpen(true);
                    }
                  : undefined
              }
              onSettingsClick={onOpenSettings}
              onAdminClick={onOpenAdmin}
            />
          )}

          {onOpenNotes && (
            <Button
              type="button"
              variant="secondary"
              onClick={onOpenNotes}
              className="w-full md:hidden"
            >
              Notes
            </Button>
          )}
          {onOpenPeople && (
            <Button
              type="button"
              variant="secondary"
              onClick={onOpenPeople}
              className="w-full md:hidden"
            >
              Community
            </Button>
          )}

          {achievementsState === 'loading' && (
            <Card aria-hidden="true" className="space-y-4">
              <div className="h-6 w-32 rounded-full bg-surface-3" />
              <div className="h-4 w-48 rounded-full bg-surface-3" />
              <div className="grid grid-cols-4 gap-2">
                {DESK_PLACEHOLDERS.map((key) => (
                  <div key={key} className="h-16 rounded-xl bg-surface-3" />
                ))}
              </div>
            </Card>
          )}
          {achievementsState === 'ready' && achievements && (
            <VirtualDesk unlockedDeskCount={achievements.length} />
          )}
        </div>

        <div className="space-y-6 min-w-0">
          <section>
            {skillsFailed ? (
              <LoadFailed
                title="Topics"
                icon={<BrainCircuit className="text-accent shrink-0" size={20} aria-hidden="true" />}
                message={errorText(skillsQuery.error)}
                onRetry={() => void skillsQuery.refetch()}
                isRetrying={skillsQuery.isFetching}
              />
            ) : (
              <TopicMinutes
                title="Topics"
                icon={<BrainCircuit className="text-accent shrink-0" size={20} aria-hidden="true" />}
                skills={skills}
              />
            )}
          </section>

          {achievementsFailed ? (
            <section>
              <LoadFailed
                title="Achievements"
                icon={<Trophy className="text-accent shrink-0" size={20} aria-hidden="true" />}
                message={errorText(achievementsQuery.error)}
                onRetry={() => void achievementsQuery.refetch()}
                isRetrying={achievementsQuery.isFetching}
              />
            </section>
          ) : (
            <AchievementsSection achievements={achievements} />
          )}

          {feedFailed ? (
            <section>
              <LoadFailed
                title="Activity Feed"
                icon={<Activity className="text-accent shrink-0" size={20} aria-hidden="true" />}
                message={errorText(feedQuery.error)}
                onRetry={() => void feedQuery.refetch()}
                isRetrying={feedQuery.isFetching}
              />
            </section>
          ) : (
            <ActivityFeedSection feed={feed} onOpenSummary={onOpenSummary} />
          )}
        </div>
      </section>

      <EditProfileModal
        isOpen={editOpen}
        editForm={editForm}
        setEditForm={setEditForm}
        editError={editError}
        editSaving={editSaving}
        onSave={handleSaveProfile}
        onClose={() => setEditOpen(false)}
      />
    </Page>
  );
};

export default Profile;
