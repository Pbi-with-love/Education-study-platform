import React from 'react';
import { motion } from 'motion/react';

interface ProfileCardProps {
  displayName: string;
  avatarUrl: string;
  level: number;
  rawRepScore: string | number;
  repScoreNum: number;
  xpForNextLevel: number;
  xpProgress: number;
  headline: string | null | undefined;
  achievementCount: number;
  onEditClick: () => void;
}

const ProfileCard: React.FC<ProfileCardProps> = ({
  displayName,
  avatarUrl,
  level,
  rawRepScore,
  repScoreNum,
  xpForNextLevel,
  xpProgress,
  headline,
  achievementCount,
  onEditClick,
}) => (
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
      {repScoreNum > 0 && (
        <span className="px-3 py-1 rounded-full bg-purple-500/20 text-purple-300 text-xs font-bold">
          {rawRepScore} XP
        </span>
      )}
    </div>
    {headline && (
      <p className="text-blue-400 text-sm md:text-base font-medium mb-4">{headline}</p>
    )}

    <div className="mb-6">
      <div className="flex items-center justify-between text-[10px] text-fg-subtle mb-1">
        <span>Level {level}</span>
        <span>{repScoreNum % xpForNextLevel} / {xpForNextLevel} XP to Level {level + 1}</span>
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
        <p className="text-lg md:text-xl font-bold">{achievementCount}</p>
        <p className="text-[8px] md:text-[10px] text-fg-subtle uppercase tracking-widest">Badges</p>
      </div>
      <div className="w-px h-6 md:h-8 bg-white/10" />
      <div className="text-center">
        <p className="text-lg md:text-xl font-bold">{rawRepScore}</p>
        <p className="text-[8px] md:text-[10px] text-fg-subtle uppercase tracking-widest">Reputation</p>
      </div>
      <div className="w-px h-6 md:h-8 bg-white/10" />
      <div className="text-center">
        <p className="text-lg md:text-xl font-bold">{level}</p>
        <p className="text-[8px] md:text-[10px] text-fg-subtle uppercase tracking-widest">Level</p>
      </div>
    </div>
    <button
      type="button"
      onClick={onEditClick}
      className="w-full py-3 md:py-4 bg-white text-black rounded-xl md:rounded-2xl font-bold hover:bg-blue-400 hover:text-white transition-all text-sm md:text-base"
    >
      Edit Neural Profile
    </button>
  </div>
);

export default ProfileCard;
