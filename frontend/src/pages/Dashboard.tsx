import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BrainCircuit,
  Clock,
  Flame,
  MessageSquare,
  Trophy,
  Users,
} from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';
import { Page } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  LoadFailed,
  StatCard,
  StudyChart,
  TopicMinutes,
  counted,
  formatMinutes,
} from '../features/progress';
import { StudyPlanEntry } from '../features/study-plan';
import { errorText } from '../lib/errors';
import {
  userAchievementsQueryOptions,
  userMetricsQueryOptions,
  userProfileQueryOptions,
  userSkillTreeQueryOptions,
} from '../services/queries';

export interface DashboardProps {
  currentUser: AuthUser | null;
  onFindRoom?: () => void;
}

type CardState = 'loading' | 'failed' | 'ready';

function queryCardState(data: unknown, isFetched: boolean): CardState {
  if (data !== undefined) return 'ready';
  return isFetched ? 'failed' : 'loading';
}

const Dashboard: React.FC<DashboardProps> = ({ currentUser, onFindRoom }) => {
  const metricsQuery = useQuery(userMetricsQueryOptions);
  const achievementsQuery = useQuery(userAchievementsQueryOptions);
  const profileQuery = useQuery(userProfileQueryOptions);
  const skillsQuery = useQuery(userSkillTreeQueryOptions);

  const isAnyPending = [metricsQuery, achievementsQuery, profileQuery, skillsQuery].some(
    (q) => !q.isFetched && q.data === undefined,
  );

  const displayName = profileQuery.data?.user.displayName ?? currentUser?.displayName;
  const metrics = metricsQuery.data ?? null;
  const achievements = achievementsQuery.data?.achievements ?? null;
  const skills = skillsQuery.data?.skills ?? null;

  const metricsState = queryCardState(metricsQuery.data, metricsQuery.isFetched);
  const metricsFailed = metricsState === 'failed';
  const achievementsState = queryCardState(achievementsQuery.data, achievementsQuery.isFetched);
  const skillsFailed = queryCardState(skillsQuery.data, skillsQuery.isFetched) === 'failed';

  const isEmpty = metrics !== null && metrics.totalMinutes === 0;

  const statCells = [
    {
      label: 'Day streak',
      icon: <Flame size={16} />,
      hint: 'A day counts when you complete a focus timer.',
      state: metricsState,
      value: metrics ? counted(metrics.currentStreak, 'day') : undefined,
    },
    {
      label: 'Rooms Joined',
      icon: <Users size={16} />,
      state: metricsState,
      value: metrics ? String(metrics.roomsJoined) : undefined,
    },
    {
      label: 'Messages Sent',
      icon: <MessageSquare size={16} />,
      state: metricsState,
      value: metrics ? String(metrics.messagesSent) : undefined,
    },
    {
      label: 'Achievements',
      icon: <Trophy size={16} />,
      state: achievementsState,
      value: achievements ? String(achievements.length) : undefined,
      onRetry: () => void achievementsQuery.refetch(),
      isRetrying: achievementsQuery.isFetching,
    },
  ];

  return (
    <Page>
      <div role="status" className="sr-only">
        {isAnyPending ? 'Loading your progress.' : ''}
      </div>

      <header className="mb-6 md:mb-8 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 sm:items-end sm:gap-x-4">
        <h2 className="text-2xl md:text-3xl font-display font-bold text-fg">
          Weekly Wrap
        </h2>
        <div className="sm:row-span-2 sm:self-end">
          <StudyPlanEntry currentUser={currentUser} />
        </div>
        <p className="col-span-2 sm:col-span-1 text-sm text-fg-muted max-w-prose">
          {`Welcome back${displayName ? `, ${displayName}` : ''}. Here are your study metrics.`}
        </p>
      </header>

      {isEmpty ? (
        <div className="space-y-8 md:space-y-12">
          <section>
            <Card className="space-y-4">
              <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
                <Activity className="text-accent shrink-0" size={20} aria-hidden="true" />
                Study Velocity
              </h3>
              <p className="text-sm text-fg-muted max-w-prose">
                Nothing measured yet. Your study time appears here after your first session.
              </p>
              <Button type="button" variant="default" onClick={onFindRoom}>
                Find a room
              </Button>
            </Card>
          </section>
        </div>
      ) : (
        <div className="space-y-8 md:space-y-12">
          <section>
            {metricsFailed ? (
              <LoadFailed
                title="Study Velocity"
                icon={<Activity className="text-accent shrink-0" size={20} aria-hidden="true" />}
                message={errorText(metricsQuery.error)}
                onRetry={() => void metricsQuery.refetch()}
                isRetrying={metricsQuery.isFetching}
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6 items-stretch">
                <Card className="lg:col-span-2 flex flex-col justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
                      <Activity className="text-accent shrink-0" size={20} aria-hidden="true" />
                      Study Velocity
                    </h3>
                    <p className="text-sm text-fg-muted">Minutes per day, last seven days</p>
                  </div>
                  <StudyChart days={metrics ? metrics.weeklyMinutes : null} />
                </Card>

                <Card className="flex flex-col justify-between gap-4">
                  <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
                    <Clock className="text-accent shrink-0" size={20} aria-hidden="true" />
                    All time
                  </h3>

                  <div className="space-y-4">
                    <div className="space-y-1">
                      <p className="text-sm text-fg-muted">Study time</p>
                      {metrics ? (
                        <p className="text-3xl font-bold tabular-nums text-fg">
                          {formatMinutes(metrics.totalMinutes)}
                        </p>
                      ) : (
                        <div aria-hidden="true" className="h-8 w-24 rounded-full bg-surface-3" />
                      )}
                    </div>

                    <div className="space-y-1">
                      <p className="text-sm text-fg-muted">Focus time</p>
                      {metrics ? (
                        <p className="text-3xl font-bold tabular-nums text-fg">
                          {formatMinutes(metrics.focusMinutes)}
                        </p>
                      ) : (
                        <div aria-hidden="true" className="h-8 w-24 rounded-full bg-surface-3" />
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-fg-muted max-w-prose">
                    Focus time is the time you were in a room while a focus timer ran.
                  </p>
                </Card>
              </div>
            )}
          </section>

          <section>
            <Card className="p-0 md:p-0 overflow-hidden">
              <div className="grid grid-cols-2 lg:grid-cols-4">
                {statCells.map((cell, i) => {
                  const dividerClasses = [
                    i % 2 === 1 ? 'border-l border-line' : '',
                    i === 2 ? 'lg:border-l lg:border-line' : '',
                    i >= 2 ? 'border-t border-line lg:border-t-0' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  return (
                    <div key={cell.label} className={`p-4 md:p-6 ${dividerClasses}`}>
                      <StatCard
                        label={cell.label}
                        icon={cell.icon}
                        hint={cell.hint}
                        state={cell.state}
                        value={cell.value}
                        onRetry={cell.onRetry}
                        isRetrying={cell.isRetrying}
                      />
                    </div>
                  );
                })}
              </div>
            </Card>
          </section>

          <section className="space-y-4">
            <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
              <BrainCircuit className="text-accent shrink-0" size={20} aria-hidden="true" />
              Topics
            </h3>

            {skillsFailed ? (
              <LoadFailed
                message={errorText(skillsQuery.error)}
                onRetry={() => void skillsQuery.refetch()}
                isRetrying={skillsQuery.isFetching}
              />
            ) : (
              <TopicMinutes skills={skills} />
            )}
          </section>
        </div>
      )}
    </Page>
  );
};

export default Dashboard;
