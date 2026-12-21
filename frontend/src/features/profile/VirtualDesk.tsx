import React from 'react';
import { Star } from 'lucide-react';
import { VIRTUAL_DESK_ITEMS } from './constants';

interface VirtualDeskProps {
  unlockedDeskCount: number;
}

const VirtualDesk: React.FC<VirtualDeskProps> = ({ unlockedDeskCount }) => (
  <div className="glass rounded-3xl p-6 md:p-8">
    <h3 className="text-base md:text-lg font-bold mb-4 flex items-center gap-2">
      <Star size={18} className="text-yellow-400" /> Virtual Desk
    </h3>
    <p className="text-xs text-fg-muted mb-4">Items unlock as you earn achievements.</p>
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
                : 'border-white/10 bg-white/5 cursor-not-allowed'
            }`}
          >
            <span className={`text-2xl ${unlocked ? '' : 'opacity-40 grayscale'}`}>{item.emoji}</span>
            <span className="text-[8px] text-fg-subtle">{unlocked ? 'Unlocked' : `+${item.required}`}</span>
          </div>
        );
      })}
    </div>
  </div>
);

export default VirtualDesk;
