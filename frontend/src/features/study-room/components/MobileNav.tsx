import React from 'react';
import { MessageSquare, Users, Video } from 'lucide-react';
import type { MobileTab } from '../types';

interface MobileNavProps {
  activeTab: MobileTab;
  onSelectMobileTab: (tab: MobileTab) => void;
}

export const MobileNav: React.FC<MobileNavProps> = ({
  activeTab,
  onSelectMobileTab,
}) => {
  return (
    <div className="md:hidden fixed bottom-0 left-0 w-full h-16 glass border-t border-white/10 z-40 flex justify-around items-center px-4">
      <button
        onClick={() => onSelectMobileTab('people')}
        className={`flex flex-col items-center gap-1 text-[9px] font-bold uppercase tracking-widest ${activeTab === 'people' ? 'text-blue-400' : 'text-white/40'}`}
      >
        <Users size={18} />People
      </button>
      <button
        onClick={() => onSelectMobileTab('video')}
        className={`flex flex-col items-center gap-1 text-[9px] font-bold uppercase tracking-widest ${activeTab === 'video' ? 'text-blue-400' : 'text-white/40'}`}
      >
        <Video size={18} />Video
      </button>
      <button
        onClick={() => onSelectMobileTab('chat')}
        className={`flex flex-col items-center gap-1 text-[9px] font-bold uppercase tracking-widest ${activeTab === 'chat' ? 'text-blue-400' : 'text-white/40'}`}
      >
        <MessageSquare size={18} />Chat
      </button>
    </div>
  );
};
