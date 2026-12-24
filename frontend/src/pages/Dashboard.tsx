import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  BrainCircuit,
  Clock,
  Flame,
  LoaderCircle,
  MessageSquare,
  Trophy,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  userAchievementsQueryOptions,
  userMetricsQueryOptions,
  userProfileQueryOptions,
  userSkillTreeQueryOptions,
} from '../services/queries';
import { Page, PageHeader } from '../components/layout/Page';
import { Badge } from '../components/ui/badge';
import { Card } from '../components/ui/card';
import type {
  AuthUser,
  SkillNode,
  WeeklyMinutesItem,
} from '@nexus/contracts';

interface DashboardProps {
  currentUser: AuthUser | null;
}

interface WeeklyChartPoint {
  label: string;
  value: number;
  pct: number;
}

interface StatCard {
  label: string;
  value: string | number;
  icon: LucideIcon;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function minutesToHours(minutes: number): string {
  return (minutes / 60).toFixed(1);
}

function getTopTopic(skills: SkillNode[]): SkillNode | null {
  if (!skills || skills.length === 0) return null;
  return skills.reduce<SkillNode | null>(
    (best, s) => (s.proficiencyScore > (best?.proficiencyScore ?? 0) ? s : best),
    null,
  );
}

function getCategoryBadgeVariant(category?: string | null): 'primary' | 'accent' | 'neutral' {
  if (category === 'programming') return 'primary';
  if (category === 'engineering') return 'accent';
  return 'neutral';
}

export function buildWeeklyChart(weeklyMinutes: WeeklyMinutesItem[]): WeeklyChartPoint[] {
  if (!weeklyMinutes || weeklyMinutes.length === 0) {
    return DAYS.map((d) => ({ label: d, value: 0, pct: 0 }));
  }
  const maxMin = Math.max(...weeklyMinutes.map((w) => w.minutes), 1);
  const byDay: Record<number, number> = {};
  weeklyMinutes.forEach((w) => {
    const [y, m, d] = w.date.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const dayIdx = (date.getDay() + 6) % 7;
    byDay[dayIdx] = (byDay[dayIdx] ?? 0) + w.minutes;
  });
  return DAYS.map((label, i) => {
    const val = byDay[i] ?? 0;
    return { label, value: val, pct: Math.round((val / maxMin) * 100) };
  });
}

const Dashboard: React.FC<DashboardProps> = ({ currentUser: _currentUser }) => {
  const metricsQuery = useQuery(userMetricsQueryOptions);
  const achievementsQuery = useQuery(userAchievementsQueryOptions);
  const profileQuery = useQuery(userProfileQueryOptions);
  const skillsQuery = useQuery(userSkillTreeQueryOptions);

  const metrics = metricsQuery.data ?? null;
  const achievements = achievementsQuery.data?.achievements ?? [];
  const profile = profileQuery.data?.user ?? null;
  const skills = skillsQuery.data?.skills ?? [];
  const isPending =
    !metricsQuery.isFetched ||
    !achievementsQuery.isFetched ||
    !profileQuery.isFetched ||
    !skillsQuery.isFetched;
  const hasError = [metricsQuery, achievementsQuery, profileQuery, skillsQuery].some(
    (q) => q.isFetched && q.data === undefined,
  );

  const chartData = buildWeeklyChart(metrics?.weeklyMinutes || []);
  const totalMinutes = metrics?.totalMinutes ?? 0;
  const focusMinutes = metrics?.focusMinutes ?? 0;
  const totalHours = minutesToHours(totalMinutes);
  const focusHours = minutesToHours(focusMinutes);
  const collabHours = minutesToHours(Math.max(0, totalMinutes - focusMinutes));
  const focusPct = totalMinutes > 0 ? Math.round((focusMinutes / totalMinutes) * 100) : 0;
  const collabPct =
    totalMinutes > 0 ? Math.round(((totalMinutes - focusMinutes) / totalMinutes) * 100) : 0;
  const topTopic = getTopTopic(skills);
  const weekSessions = (metrics?.weeklyMinutes || []).filter((w) => w.minutes > 0).length;

  const statCards: StatCard[] = [
    { label: 'Rooms Joined', value: metrics?.roomsJoined ?? '—', icon: Users },
    { label: 'Messages Sent', value: metrics?.messagesSent ?? '—', icon: MessageSquare },
    { label: 'Achievements', value: achievements.length, icon: Trophy },
    { label: 'Current Streak', value: metrics?.currentStreak ?? 0, icon: Flame },
  ];

  if (isPending) {
    return (
      <Page>
        <div className="flex items-center justify-center py-24">
          <LoaderCircle className="animate-spin text-primary" size={24} />
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        title="Weekly Wrap"
        description={`Welcome back${profile?.displayName ? `, ${profile.displayName}` : ''}. Here are your study metrics.`}
      />

      {hasError && (
        <div className="bg-danger-tint text-danger rounded-2xl p-4 flex items-center gap-3 mb-6">
          <AlertCircle size={20} className="shrink-0" />
          <p className="text-sm">Failed to load dashboard data.</p>
        </div>
      )}

      <div className="space-y-8 md:space-y-12">
        <section>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6 items-stretch">
            <Card className="lg:col-span-2 flex flex-col justify-between gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
                  <Activity className="text-accent shrink-0" size={20} />
                  Study Velocity
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="neutral">{weekSessions} days active</Badge>
                  <Badge variant="neutral">{achievements.length} achievements</Badge>
                </div>
              </div>

              <div className="h-48 flex items-end justify-between gap-2 md:gap-4">
                {chartData.map((day, i) => (
                  <div key={day.label} className="flex-1 h-full flex flex-col items-center gap-2">
                    <div className="flex-1 min-h-0 w-full flex items-end">
                      <motion.div
                        data-gradient="chart"
                        initial={{ height: 0 }}
                        animate={{ height: `${Math.max(day.pct, 2)}%` }}
                        transition={{ duration: 0.6, delay: i * 0.05 }}
                        className="w-full rounded-t-xl bg-gradient-to-t from-primary-tint to-primary"
                      />
                    </div>
                    <span className="text-xs text-fg-muted">{day.label}</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="flex flex-col justify-between gap-4">
              <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
                <Clock className="text-accent shrink-0" size={20} />
                Total Focus
              </h3>

              <div className="space-y-1">
                <p className="text-3xl font-bold tabular-nums text-fg">
                  {totalHours} <span className="text-sm font-normal text-fg-muted">Hrs</span>
                </p>
                <p className="text-sm text-fg-muted">All-time study hours</p>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-fg-muted">Deep Work</span>
                    <span className="font-bold tabular-nums text-fg">{focusHours}h</span>
                  </div>
                  <div className="w-full h-2 bg-surface-3 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${focusPct}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-fg-muted">Collaborative</span>
                    <span className="font-bold tabular-nums text-fg">{collabHours}h</span>
                  </div>
                  <div className="w-full h-2 bg-surface-3 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${collabPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </section>

        <section>
          <Card className="p-0 md:p-0 overflow-hidden">
            <div className="grid grid-cols-2 lg:grid-cols-4">
              {statCards.map((stat, i) => {
                const dividerClasses = [
                  i % 2 === 1 ? 'border-l border-line' : '',
                  i === 2 ? 'lg:border-l lg:border-line' : '',
                  i >= 2 ? 'border-t border-line lg:border-t-0' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <div key={stat.label} className={`p-4 md:p-6 space-y-2 ${dividerClasses}`}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-2xl font-bold tabular-nums text-fg">{stat.value}</p>
                      <stat.icon className="text-fg-muted shrink-0" size={16} aria-hidden="true" />
                    </div>
                    <p className="text-sm text-fg-muted">{stat.label}</p>
                  </div>
                );
              })}
            </div>
          </Card>
        </section>

        <section>
          <Card className="space-y-4">
            <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
              <BrainCircuit className="text-accent shrink-0" size={20} />
              Skill Tree
            </h3>

            {skills.length === 0 ? (
              <p className="text-sm text-fg-muted">Join study rooms to build your skill tree.</p>
            ) : (
              <div className="space-y-4">
                {skills.map((skill, i) => {
                  const pct = Math.min(100, Math.round(skill.proficiencyScore));
                  return (
                    <div key={skill.slug || i} className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                          <span className="text-base font-bold text-fg break-words min-w-0">
                            {skill.name}
                          </span>
                          <Badge variant={getCategoryBadgeVariant(skill.category)}>
                            {skill.category}
                          </Badge>
                        </div>
                        <span className="text-sm font-bold tabular-nums text-fg shrink-0">
                          {pct}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-surface-3 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </section>

        <section>
          <Card className="space-y-4">
            <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
              <Zap className="text-accent shrink-0" size={20} />
              Recap
            </h3>
            <p className="text-sm text-fg-muted max-w-prose">
              {weekSessions > 0
                ? `Based on your ${weekSessions} active session${weekSessions !== 1 ? 's' : ''} this week, you're making real progress${topTopic ? ` in ${topTopic.name}` : ''}. Keep up the momentum! 🔥`
                : profile
                ? `Welcome back, ${profile.displayName || profile.username}! You're Level ${profile.level || 1} with ${profile.reputationScore || 0} reputation XP. Join a study room to build your skill tree and earn more achievements.`
                : 'Start your first study session to get personalized insights based on your progress.'}
            </p>
          </Card>
        </section>
      </div>
    </Page>
  );
};

export default Dashboard;
