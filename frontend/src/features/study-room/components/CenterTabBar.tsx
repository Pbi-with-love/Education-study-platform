import React from 'react';
import { HelpCircle, Lock, Users, Video } from 'lucide-react';
import type { CenterTab } from '../types';

interface CenterTabBarProps {
  centerTab: CenterTab;
  onSelectCenterTab: (tab: CenterTab) => void;
  questionsCount: number;
  roomAiCount: number;
  privateAiCount: number;
}

export const CenterTabBar: React.FC<CenterTabBarProps> = ({
  centerTab,
  onSelectCenterTab,
  questionsCount,
  roomAiCount,
  privateAiCount,
}) => {
  return (
    <div className="flex gap-2 rounded-2xl bg-white/5 p-1 w-fit flex-wrap">
      <button
        onClick={() => onSelectCenterTab('video')}
        className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${centerTab === 'video' ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/60'}`}
      >
        <Video size={14} className="inline mr-2" />Video
      </button>
      <button
        onClick={() => onSelectCenterTab('questions')}
        className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 ${centerTab === 'questions' ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/60'}`}
      >
        <HelpCircle size={14} />
        Questions
        {questionsCount > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-blue-500/25 text-blue-300 text-[10px] font-bold">
            {questionsCount}
          </span>
        )}
      </button>
      <button
        onClick={() => onSelectCenterTab('room-ai')}
        className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 ${centerTab === 'room-ai' ? 'bg-purple-500/20 text-purple-200' : 'text-white/40 hover:text-white/60'}`}
      >
        <Users size={14} />
        Room AI
        {roomAiCount > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-purple-500/25 text-purple-300 text-[10px] font-bold">
            {roomAiCount}
          </span>
        )}
      </button>
      <button
        onClick={() => onSelectCenterTab('my-ai')}
        className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 ${centerTab === 'my-ai' ? 'bg-teal-500/20 text-teal-200' : 'text-white/40 hover:text-white/60'}`}
      >
        <Lock size={14} />
        My AI
        {privateAiCount > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-teal-500/25 text-teal-300 text-[10px] font-bold">
            {privateAiCount}
          </span>
        )}
      </button>
    </div>
  );
};
