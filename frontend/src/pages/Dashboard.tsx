import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Sparkles,
  ChevronRight,
  BrainCircuit,
  Trophy,
  Flame,
  MessageSquare,
  LoaderCircle,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  getUserAchievements,
  getUserMetrics,
  getUserProfile,
  getUserSkillTree,
} from '../services/userService';
import type {
  AuthUser,
  SkillNode,
  UserAchievement,
  UserMetricsResponse,
  UserProfile,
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
  sub: string;
  icon: LucideIcon;
  color: string;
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

const CATEGORY_COLORS: Record<string, string> = {
  programming: 'bg-blue-500/20 text-blue-300',
  engineering: 'bg-purple-500/20 text-purple-300',
  'data-science': 'bg-cyan-500/20 text-cyan-300',
  default: 'bg-white/10 text-fg-muted',
};

const Dashboard: React.FC<DashboardProps> = ({ currentUser: _currentUser }) => {
  const [metrics, setMetrics] = useState<UserMetricsResponse | null>(null);
  const [achievements, setAchievements] = useState<UserAchievement[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [skills, setSkills] = useState<SkillNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      setLoading(true);
      setError('');
      try {
        const [metricsRes, achievementsRes, profileRes, skillsRes] = await Promise.allSettled([
          getUserMetrics(),
          getUserAchievements(),
          getUserProfile(),
          getUserSkillTree(),
        ]);
        if (cancelled) return;
        if (metricsRes.status === 'fulfilled') setMetrics(metricsRes.value);
        if (achievementsRes.status === 'fulfilled') setAchievements(achievementsRes.value.achievements || []);
        if (profileRes.status === 'fulfilled') setProfile(profileRes.value.user || null);
        if (skillsRes.status === 'fulfilled') setSkills(skillsRes.value.skills || []);
      } catch {
        if (!cancelled) setError('Failed to load dashboard data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  const chartData = buildWeeklyChart(metrics?.weeklyMinutes || []);
  const totalMinutes = metrics?.totalMinutes ?? 0;
  const focusMinutes = metrics?.focusMinutes ?? 0;
  const totalHours = minutesToHours(totalMinutes);
  const focusHours = minutesToHours(focusMinutes);
  const topTopic = getTopTopic(skills);
  const weekSessions = (metrics?.weeklyMinutes || []).filter((w) => w.minutes > 0).length;

  const statCards: StatCard[] = [
    { label: 'Rooms Joined', value: metrics?.roomsJoined ?? '—', sub: 'Total sessions', icon: Users, color: 'text-blue-400' },
    { label: 'Messages Sent', value: metrics?.messagesSent ?? '—', sub: 'Contributions', icon: MessageSquare, color: 'text-purple-400' },
    { label: 'Achievements', value: achievements.length, sub: 'Unlocked', icon: Trophy, color: 'text-yellow-400' },
    { label: 'Current Streak', value: metrics?.currentStreak ?? 0, sub: 'Days', icon: Flame, color: 'text-orange-400' },
  ];

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[40vh]">
        <LoaderCircle className="animate-spin text-blue-400" size={32} />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 pb-24 md:pb-8">
      <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-8 md:mb-12 gap-4 sm:gap-0">
        <div>
          <h2 className="text-3xl md:text-4xl font-display font-bold mb-2">Weekly Wrap</h2>
          <p className="text-fg-muted text-sm md:text-base">
            Welcome back{profile?.displayName ? `, ${profile.displayName}` : ''}. Here are your study metrics.
          </p>
        </div>
        <button type="button" className="w-full sm:w-auto px-6 py-3 glass rounded-xl flex items-center justify-center gap-2 font-bold hover:bg-white/10 transition-all">
          <Sparkles size={18} className="text-blue-400" /> Generate Report
        </button>
      </header>

      {error && (
        <div className="mb-6 glass rounded-2xl p-4 text-red-300 text-sm">{error}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 md:gap-8 mb-6 md:mb-8">
        <div className="glass rounded-3xl p-6 md:p-8 lg:col-span-2">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-8 gap-4 sm:gap-0">
            <h3 className="text-lg md:text-xl font-bold">Study Velocity</h3>
            <div className="flex gap-2">
              <span className="px-3 py-1 rounded-full bg-blue-500/20 text-blue-400 text-[10px] font-bold">
                {weekSessions} days active
              </span>
              <span className="px-3 py-1 rounded-full bg-purple-500/20 text-purple-400 text-[10px] font-bold">
                {achievements.length} achievements
              </span>
            </div>
          </div>
          <div className="h-48 md:h-64 flex items-end justify-between gap-2 md:gap-4">
            {chartData.map((day, i) => (
              <div key={i} className="flex-1 h-full flex flex-col items-center gap-3 md:gap-4">
                <div className="flex-1 min-h-0 w-full flex items-end">
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${Math.max(day.pct, 2)}%` }}
                    transition={{ duration: 1, delay: i * 0.1 }}
                    className={`w-full rounded-t-lg md:rounded-t-xl bg-gradient-to-t ${day.pct > 60 ? 'from-blue-600 to-blue-400' : 'from-white/5 to-white/10'}`}
                  />
                </div>
                <span className="text-[8px] md:text-[10px] font-bold text-fg-subtle uppercase">{day.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="glass rounded-3xl p-6 md:p-8 flex flex-col justify-between min-h-[300px]">
          <div>
            <h3 className="text-lg md:text-xl font-bold mb-2">Total Focus</h3>
            <p className="text-3xl md:text-4xl font-display font-bold text-blue-400">
              {totalHours} <span className="text-base md:text-lg text-fg-muted">Hrs</span>
            </p>
            <p className="text-[10px] md:text-xs text-green-400 mt-2 flex items-center gap-1">
              <ChevronRight size={12} className="-rotate-90" /> All-time study hours
            </p>
          </div>
          <div className="space-y-4 mt-8 lg:mt-0">
            <div className="flex items-center justify-between text-xs md:text-sm">
              <span className="text-fg-muted">Deep Work</span>
              <span className="font-bold">{focusHours}h</span>
            </div>
            <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 transition-all duration-1000"
                style={{ width: `${totalMinutes > 0 ? Math.round((focusMinutes / totalMinutes) * 100) : 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs md:text-sm">
              <span className="text-fg-muted">Collaborative</span>
              <span className="font-bold">{minutesToHours(Math.max(0, totalMinutes - focusMinutes))}h</span>
            </div>
            <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
              <div
                className="h-full bg-purple-500 transition-all duration-1000"
                style={{ width: `${totalMinutes > 0 ? Math.round(((totalMinutes - focusMinutes) / totalMinutes) * 100) : 0}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6 mb-6 md:mb-8">
        {statCards.map((stat, i) => (
          <div key={i} className="glass rounded-2xl p-4 md:p-6">
            <div className="flex items-center justify-between mb-4">
              <stat.icon className={stat.color} size={18} />
              <span className="text-[8px] md:text-[10px] font-bold text-fg-subtle uppercase tracking-widest">Live</span>
            </div>
            <p className="text-xl md:text-2xl font-display font-bold">{stat.value}</p>
            <p className="text-[10px] md:text-xs text-fg-muted truncate">{stat.label}</p>
          </div>
        ))}
      </div>

      <div className="glass rounded-3xl p-6 md:p-8 mb-6 md:mb-8">
        <div className="flex items-center gap-3 mb-6">
          <BrainCircuit className="text-blue-400" size={20} />
          <h3 className="text-lg md:text-xl font-bold">Skill Tree</h3>
        </div>
        {skills.length === 0 ? (
          <p className="text-fg-muted text-sm">Join study rooms to build your skill tree.</p>
        ) : (
          <div className="space-y-4">
            {skills.map((skill, i) => {
              const pct = Math.min(100, Math.round(skill.proficiencyScore));
              const catColor = CATEGORY_COLORS[skill.category] || CATEGORY_COLORS.default;
              return (
                <div key={i}>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-sm">{skill.name}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${catColor}`}>{skill.category}</span>
                    </div>
                    <span className="text-xs font-bold text-fg-muted">{pct}%</span>
                  </div>
                  <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 1, delay: i * 0.1 }}
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 to-purple-500"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="glass rounded-3xl p-6 md:p-8 border border-blue-500/20">
        <div className="flex items-center gap-3 mb-4">
          <Zap className="text-yellow-400" size={20} />
          <h3 className="text-lg font-bold">Recap</h3>
          <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[10px] font-bold uppercase">Smart Insights</span>
        </div>
        <p className="text-white/70 text-sm leading-relaxed">
          {weekSessions > 0
            ? `Based on your ${weekSessions} active session${weekSessions !== 1 ? 's' : ''} this week, you're making real progress${topTopic ? ` in ${topTopic.name}` : ''}. Keep up the momentum! 🔥`
            : profile
            ? `Welcome back, ${profile.displayName || profile.username}! You're Level ${profile.level || 1} with ${profile.reputationScore || 0} reputation XP. Join a study room to build your skill tree and earn more achievements.`
            : 'Start your first study session to get personalized insights based on your progress.'}
        </p>
      </div>
    </div>
  );
};

export default Dashboard;
