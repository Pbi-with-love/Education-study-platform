import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Target,
  Zap,
  Star,
  Sparkles,
  BrainCircuit,
  Trophy,
  Flame,
  LoaderCircle,
  Activity,
  BookOpen,
  MessageSquare,
  Users,
} from 'lucide-react';
import { http } from '../lib/http';

const RARITY_COLORS = {
  common: 'border-white/20 bg-white/5 text-white/70',
  rare: 'border-blue-500/40 bg-blue-500/10 text-blue-300',
  epic: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
  legendary: 'border-yellow-500/40 bg-yellow-500/10 text-yellow-300',
};

const RARITY_BADGE = {
  common: 'bg-white/10 text-white/50',
  rare: 'bg-blue-500/20 text-blue-300',
  epic: 'bg-purple-500/20 text-purple-300',
  legendary: 'bg-yellow-500/20 text-yellow-300',
};

const CATEGORY_COLORS = {
  programming: 'bg-blue-500/20 text-blue-300',
  engineering: 'bg-purple-500/20 text-purple-300',
  'data-science': 'bg-cyan-500/20 text-cyan-300',
  default: 'bg-white/10 text-white/50',
};

const VIRTUAL_DESK_ITEMS = [
  { emoji: '📚', label: 'Bookshelf', required: 1, description: 'Earned your first achievement' },
  { emoji: '⚡', label: 'Energy Orb', required: 3, description: 'Unlocked 3 achievements' },
  { emoji: '🏆', label: 'Trophy', required: 5, description: 'Collected 5 achievements' },
  { emoji: '🌟', label: 'Star Fragment', required: 10, description: 'Mastered 10 achievements' },
];

const ACTIVITY_ICONS = {
  room_join: Users,
  message_sent: MessageSquare,
  achievement_earned: Trophy,
  room_created: BrainCircuit,
  default: Activity,
};

function formatRelativeTime(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 1) return 'just now';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

// Build radar polygon from top 5 topics (or defaults)
function buildRadarPoints(skills) {
  const labels = skills.length >= 5
    ? skills.slice(0, 5).map((s) => s.name.split(' ')[0].toUpperCase())
    : ['LOGIC', 'CREATIVITY', 'SPEED', 'SOCIAL', 'FOCUS'];

  const values = skills.length >= 5
    ? skills.slice(0, 5).map((s) => Math.min(100, s.proficiencyScore) / 100)
    : [0.6, 0.7, 0.5, 0.8, 0.65];

  const cx = 50;
  const cy = 50;
  const r = 38;
  const n = 5;

  const points = values.map((v, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    const x = cx + r * v * Math.cos(angle);
    const y = cy + r * v * Math.sin(angle);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const labelPoints = labels.map((label, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    const lx = cx + (r + 14) * Math.cos(angle);
    const ly = cy + (r + 14) * Math.sin(angle);
    return { label, x: lx, y: ly };
  });

  return { points: points.join(' '), labelPoints };
}

const Profile = ({ currentUser }) => {
  const [profile, setProfile] = useState(null);
  const [skills, setSkills] = useState([]);
  const [achievements, setAchievements] = useState([]);
  const [feed, setFeed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const [profileRes, skillsRes, achievementsRes, feedRes] = await Promise.allSettled([
          http('/api/users/profile'),
          http('/api/users/skill-tree'),
          http('/api/users/achievements'),
          http('/api/users/feed'),
        ]);
        if (cancelled) return;
        if (profileRes.status === 'fulfilled') setProfile(profileRes.value.user || null);
        if (skillsRes.status === 'fulfilled') setSkills(skillsRes.value.skills || []);
        if (achievementsRes.status === 'fulfilled') setAchievements(achievementsRes.value.achievements || []);
        if (feedRes.status === 'fulfilled') setFeed(feedRes.value.feed || []);
      } catch (err) {
        if (!cancelled) setError('Failed to load profile data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[40vh]">
        <LoaderCircle className="animate-spin text-blue-400" size={32} />
      </div>
    );
  }

  const displayName = profile?.displayName || profile?.username || currentUser?.displayName || currentUser?.username || 'Nexus User';
  const avatarSeed = profile?.id || currentUser?.id || 'user';
  const avatarUrl = profile?.avatarUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${avatarSeed}`;
  const level = profile?.level || 1;
  const repScore = profile?.reputationScore || 0;
  const xpForNextLevel = level * 100;
  const xpProgress = Math.min(100, Math.round((repScore % xpForNextLevel) / xpForNextLevel * 100));

  const { points: radarPoints, labelPoints } = buildRadarPoints(skills);
  const unlockedDeskCount = achievements.length;

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto pb-24 md:pb-8">
      {error && (
        <div className="mb-6 glass rounded-2xl p-4 text-red-300 text-sm">{error}</div>
      )}

      <div className="flex flex-col lg:flex-row gap-8 md:gap-12 items-start">
        {/* Left column */}
        <div className="w-full lg:w-1/3 space-y-6 md:space-y-8">

          {/* Profile card */}
          <div className="glass rounded-[30px] md:rounded-[40px] p-6 md:p-8 text-center relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-br from-blue-500/20 to-purple-600/20 -z-10" />
            <div className="w-24 h-24 md:w-32 md:h-32 rounded-full border-4 border-[#0A0A0A] bg-gradient-to-br from-orange-400 to-pink-500 mx-auto mb-4 md:mb-6 overflow-hidden shadow-2xl">
              <img src={avatarUrl} alt={displayName} />
            </div>
            <div className="flex items-center justify-center gap-2 mb-1">
              <h2 className="text-2xl md:text-3xl font-display font-bold">{displayName}</h2>
            </div>
            <div className="flex items-center justify-center gap-2 mb-2">
              <span className="px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-bold">
                Level {level}
              </span>
              {repScore > 0 && (
                <span className="px-3 py-1 rounded-full bg-purple-500/20 text-purple-300 text-xs font-bold">
                  {repScore} XP
                </span>
              )}
            </div>
            {profile?.headline && (
              <p className="text-blue-400 text-sm md:text-base font-medium mb-4">{profile.headline}</p>
            )}

            {/* XP Progress bar */}
            <div className="mb-6">
              <div className="flex items-center justify-between text-[10px] text-white/40 mb-1">
                <span>Level {level}</span>
                <span>{repScore % xpForNextLevel} / {xpForNextLevel} XP to Level {level + 1}</span>
              </div>
              <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${xpProgress}%` }}
                  transition={{ duration: 1 }}
                  className="h-full bg-gradient-to-r from-blue-500 to-purple-500 rounded-full"
                />
              </div>
            </div>

            <div className="flex items-center justify-center gap-3 md:gap-4 mb-6 md:mb-8">
              <div className="text-center">
                <p className="text-lg md:text-xl font-bold">{achievements.length}</p>
                <p className="text-[8px] md:text-[10px] text-white/40 uppercase tracking-widest">Badges</p>
              </div>
              <div className="w-px h-6 md:h-8 bg-white/10" />
              <div className="text-center">
                <p className="text-lg md:text-xl font-bold">{repScore}</p>
                <p className="text-[8px] md:text-[10px] text-white/40 uppercase tracking-widest">Reputation</p>
              </div>
              <div className="w-px h-6 md:h-8 bg-white/10" />
              <div className="text-center">
                <p className="text-lg md:text-xl font-bold">{level}</p>
                <p className="text-[8px] md:text-[10px] text-white/40 uppercase tracking-widest">Level</p>
              </div>
            </div>
            <button
              onClick={() => {
                setEditForm({
                  displayName: profile?.displayName || '',
                  username: profile?.username || '',
                  headline: profile?.headline || '',
                  bio: profile?.bio || '',
                });
                setEditError('');
                setEditOpen(true);
              }}
              className="w-full py-3 md:py-4 bg-white text-black rounded-xl md:rounded-2xl font-bold hover:bg-blue-400 hover:text-white transition-all text-sm md:text-base"
            >
              Edit Neural Profile
            </button>
          </div>

          {/* Skill Archetype radar */}
          <div className="glass rounded-3xl p-6 md:p-8">
            <h3 className="text-base md:text-lg font-bold mb-6 flex items-center gap-2">
              <Target size={18} className="text-blue-400" /> Skill Archetype
            </h3>
            <div className="relative w-44 h-44 md:w-52 md:h-52 mx-auto">
              <svg viewBox="0 0 100 100" className="w-full h-full">
                {/* Background rings */}
                {[38, 28, 18, 8].map((r) => (
                  <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="0.5" />
                ))}
                {/* Skill polygon */}
                <polygon
                  points={radarPoints}
                  fill="rgba(96,165,250,0.25)"
                  stroke="rgba(96,165,250,0.7)"
                  strokeWidth="1.5"
                />
                {/* Labels */}
                {labelPoints.map((lp, i) => (
                  <text
                    key={i}
                    x={lp.x}
                    y={lp.y}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize="5"
                    fill="rgba(255,255,255,0.45)"
                    fontWeight="bold"
                  >
                    {lp.label}
                  </text>
                ))}
              </svg>
            </div>
          </div>

          {/* Virtual Desk */}
          <div className="glass rounded-3xl p-6 md:p-8">
            <h3 className="text-base md:text-lg font-bold mb-4 flex items-center gap-2">
              <Star size={18} className="text-yellow-400" /> Virtual Desk
            </h3>
            <p className="text-xs text-white/40 mb-4">Items unlock as you earn achievements.</p>
            <div className="flex gap-3 flex-wrap">
              {VIRTUAL_DESK_ITEMS.map((item) => {
                const unlocked = unlockedDeskCount >= item.required;
                return (
                  <div
                    key={item.label}
                    title={unlocked ? item.description : `Earn ${item.required} achievement${item.required !== 1 ? 's' : ''} to unlock`}
                    className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center gap-0.5 border transition-all ${
                      unlocked
                        ? 'border-yellow-500/30 bg-yellow-500/10 cursor-default'
                        : 'border-white/10 bg-white/5 opacity-40 grayscale cursor-not-allowed'
                    }`}
                  >
                    <span className="text-2xl">{item.emoji}</span>
                    <span className="text-[8px] text-white/40">{unlocked ? 'Unlocked' : `+${item.required}`}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right column */}
        <div className="flex-1 w-full space-y-8">

          {/* Skill Tree */}
          <section className="glass rounded-3xl p-6 md:p-8">
            <h3 className="text-xl md:text-2xl font-display font-bold mb-6 flex items-center gap-3">
              <BrainCircuit className="text-blue-400" size={22} /> Skill Tree
            </h3>
            {skills.length === 0 ? (
              <p className="text-white/40 text-sm">Join study rooms to build your skill tree.</p>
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
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${catColor}`}>
                            {skill.category}
                          </span>
                          {skill.sessionsJoined > 0 && (
                            <span className="text-[10px] text-white/30">{skill.sessionsJoined} sessions</span>
                          )}
                        </div>
                        <span className="text-xs font-bold text-white/60">{pct}%</span>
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
          </section>

          {/* Achievements */}
          <section>
            <h3 className="text-xl md:text-2xl font-display font-bold mb-6">Achievements</h3>
            {achievements.length === 0 ? (
              <p className="text-white/40 text-sm">No achievements yet. Join a study room to earn your first badge!</p>
            ) : (
              <div className="flex flex-wrap gap-3 md:gap-4">
                {achievements.map((badge, i) => {
                  const rarityClass = RARITY_COLORS[badge.rarity] || RARITY_COLORS.common;
                  const badgeClass = RARITY_BADGE[badge.rarity] || RARITY_BADGE.common;
                  return (
                    <div
                      key={i}
                      className={`glass rounded-xl md:rounded-2xl px-3 md:px-4 py-2 md:py-3 border ${rarityClass}`}
                      title={badge.description}
                    >
                      <div className="flex items-center gap-2 md:gap-3">
                        <Trophy size={16} className="shrink-0" />
                        <div>
                          <span className="text-xs md:text-sm font-medium block">{badge.name}</span>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${badgeClass}`}>
                            {badge.rarity}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Activity Feed */}
          <section>
            <h3 className="text-xl md:text-2xl font-display font-bold mb-6">Activity Feed</h3>
            {feed.length === 0 ? (
              <p className="text-white/40 text-sm">No activity yet. Start participating in study rooms!</p>
            ) : (
              <div className="space-y-3">
                {feed.map((item, i) => {
                  const IconComponent = ACTIVITY_ICONS[item.activity_type] || ACTIVITY_ICONS.default;
                  return (
                    <div key={item.id || i} className="glass rounded-2xl p-4 flex items-start gap-4">
                      <div className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center shrink-0">
                        <IconComponent size={16} className="text-white/50" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-white/80">{item.summary || item.activity_type}</p>
                        <p className="text-[10px] text-white/30 mt-1">{formatRelativeTime(item.created_at)}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="glass rounded-[28px] p-6 md:p-8 w-full max-w-md"
          >
            <h3 className="text-xl font-display font-bold mb-6">Edit Neural Profile</h3>

            <div className="space-y-4">
              <div>
                <label className="block text-xs text-white/50 mb-1 uppercase tracking-widest">Display Name</label>
                <input
                  type="text"
                  value={editForm.displayName}
                  onChange={(e) => setEditForm((f) => ({ ...f, displayName: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-blue-500/50 transition-colors"
                  placeholder="Your display name"
                />
              </div>

              <div>
                <label className="block text-xs text-white/50 mb-1 uppercase tracking-widest">Username</label>
                <input
                  type="text"
                  value={editForm.username}
                  onChange={(e) => setEditForm((f) => ({ ...f, username: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-blue-500/50 transition-colors"
                  placeholder="your_username"
                />
              </div>

              <div>
                <label className="block text-xs text-white/50 mb-1 uppercase tracking-widest">Headline</label>
                <input
                  type="text"
                  value={editForm.headline}
                  onChange={(e) => setEditForm((f) => ({ ...f, headline: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-blue-500/50 transition-colors"
                  placeholder="Your headline"
                />
              </div>

              <div>
                <label className="block text-xs text-white/50 mb-1 uppercase tracking-widest">Bio</label>
                <textarea
                  value={editForm.bio}
                  onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))}
                  rows={3}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-blue-500/50 transition-colors resize-none"
                  placeholder="Tell the network about yourself..."
                />
              </div>
            </div>

            {editError && (
              <p className="mt-4 text-sm text-red-400">{editError}</p>
            )}

            <div className="flex gap-3 mt-6">
              <button
                onClick={async () => {
                  setEditSaving(true);
                  setEditError('');
                  try {
                    const result = await http('/api/users/profile', {
                      method: 'PUT',
                      body: JSON.stringify(editForm),
                    });
                    setProfile((prev) => ({
                      ...prev,
                      displayName: result.user?.displayName ?? prev?.displayName,
                      username: result.user?.username ?? prev?.username,
                      headline: result.user?.headline ?? prev?.headline,
                      bio: result.user?.bio ?? prev?.bio,
                    }));
                    setEditOpen(false);
                  } catch (err) {
                    setEditError(err?.message || 'Failed to save profile. Please try again.');
                  } finally {
                    setEditSaving(false);
                  }
                }}
                disabled={editSaving}
                className="flex-1 py-3 bg-white text-black rounded-xl font-bold hover:bg-blue-400 hover:text-white transition-all text-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {editSaving && <LoaderCircle size={14} className="animate-spin" />}
                {editSaving ? 'Saving...' : 'Save Changes'}
              </button>
              <button
                onClick={() => setEditOpen(false)}
                disabled={editSaving}
                className="px-6 py-3 bg-white/5 border border-white/10 rounded-xl font-bold hover:bg-white/10 transition-all text-sm disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
};

export default Profile;
