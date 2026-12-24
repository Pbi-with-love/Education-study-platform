import React, { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import {
  getUserAchievements,
  getUserFeed,
  getUserProfile,
  getUserSkillTree,
  updateUserProfile,
} from '../services/userService';
import { buildRadarPoints, type EditProfileForm } from '../features/profile/constants';
import ProfileCard from '../features/profile/ProfileCard';
import SkillRadar from '../features/profile/SkillRadar';
import VirtualDesk from '../features/profile/VirtualDesk';
import SkillTreeSection from '../features/profile/SkillTreeSection';
import AchievementsSection from '../features/profile/AchievementsSection';
import ActivityFeedSection from '../features/profile/ActivityFeedSection';
import EditProfileModal from '../features/profile/EditProfileModal';
import type {
  ActivityFeedItem,
  AuthUser,
  SkillNode,
  UserAchievement,
  UserProfile,
} from '@nexus/contracts';

interface ProfileProps {
  currentUser: AuthUser | null;
}

const EMPTY_FORM: EditProfileForm = {
  displayName: '',
  username: '',
  headline: '',
  bio: '',
};

const Profile: React.FC<ProfileProps> = ({ currentUser }) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [skills, setSkills] = useState<SkillNode[]>([]);
  const [achievements, setAchievements] = useState<UserAchievement[]>([]);
  const [feed, setFeed] = useState<ActivityFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditProfileForm>(EMPTY_FORM);
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      setLoading(true);
      setError('');
      try {
        const [profileRes, skillsRes, achievementsRes, feedRes] = await Promise.allSettled([
          getUserProfile(),
          getUserSkillTree(),
          getUserAchievements(),
          getUserFeed(),
        ]);
        if (cancelled) return;
        if (profileRes.status === 'fulfilled') setProfile(profileRes.value.user || null);
        if (skillsRes.status === 'fulfilled') setSkills(skillsRes.value.skills || []);
        if (achievementsRes.status === 'fulfilled') setAchievements(achievementsRes.value.achievements || []);
        if (feedRes.status === 'fulfilled') setFeed(feedRes.value.feed || []);
      } catch {
        if (!cancelled) setError('Failed to load profile data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  async function handleSaveProfile(): Promise<void> {
    setEditSaving(true);
    setEditError('');
    try {
      const result = await updateUserProfile(editForm);
      setProfile((prev) => {
        if (!prev) {
          return result.user
            ? {
                id: result.user.userId,
                email: currentUser?.email ?? '',
                username: result.user.username,
                displayName: result.user.displayName,
                avatarUrl: result.user.avatarUrl,
                bio: result.user.bio,
                headline: result.user.headline,
                level: result.user.level,
                reputationScore: result.user.reputationScore,
              }
            : null;
        }
        return {
          ...prev,
          displayName: result.user?.displayName ?? prev.displayName,
          username: result.user?.username ?? prev.username,
          headline: result.user?.headline ?? prev.headline,
          bio: result.user?.bio ?? prev.bio,
        };
      });
      setEditOpen(false);
    } catch (err) {
      setEditError(err instanceof Error && err.message ? err.message : 'Failed to save profile. Please try again.');
    } finally {
      setEditSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[40vh]">
        <LoaderCircle className="animate-spin text-blue-400" size={32} />
      </div>
    );
  }

  const displayName =
    profile?.displayName || profile?.username || currentUser?.displayName || currentUser?.username || 'Nexus User';
  const avatarSeed = profile?.id || currentUser?.id || 'user';
  const avatarUrl = profile?.avatarUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${avatarSeed}`;
  const level = profile?.level || 1;
  const rawRepScore = profile?.reputationScore || 0;
  const repScoreNum = Number(rawRepScore) || 0;
  const xpForNextLevel = level * 100;
  const xpProgress = Math.min(100, Math.round(((repScoreNum % xpForNextLevel) / xpForNextLevel) * 100));

  const { points: radarPoints, labelPoints } = buildRadarPoints(skills);
  const unlockedDeskCount = achievements.length;

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto pb-24 md:pb-8">
      {error && (
        <div className="mb-6 glass rounded-2xl p-4 text-red-300 text-sm">{error}</div>
      )}

      <div className="flex flex-col lg:flex-row gap-8 md:gap-12 items-start">
        <div className="w-full lg:w-1/3 space-y-6 md:space-y-8">
          <ProfileCard
            displayName={displayName}
            avatarUrl={avatarUrl}
            level={level}
            rawRepScore={rawRepScore}
            repScoreNum={repScoreNum}
            xpForNextLevel={xpForNextLevel}
            xpProgress={xpProgress}
            headline={profile?.headline}
            achievementCount={achievements.length}
            onEditClick={() => {
              setEditForm({
                displayName: profile?.displayName || '',
                username: profile?.username || '',
                headline: profile?.headline || '',
                bio: profile?.bio || '',
              });
              setEditError('');
              setEditOpen(true);
            }}
          />
          <SkillRadar radarPoints={radarPoints} labelPoints={labelPoints} />
          <VirtualDesk unlockedDeskCount={unlockedDeskCount} />
        </div>

        <div className="flex-1 w-full space-y-8">
          <SkillTreeSection skills={skills} />
          <AchievementsSection achievements={achievements} />
          <ActivityFeedSection feed={feed} />
        </div>
      </div>

      <EditProfileModal
        isOpen={editOpen}
        editForm={editForm}
        setEditForm={setEditForm}
        editError={editError}
        editSaving={editSaving}
        onSave={handleSaveProfile}
        onClose={() => setEditOpen(false)}
      />
    </div>
  );
};

export default Profile;
