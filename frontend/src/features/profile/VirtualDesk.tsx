import React from 'react';
import { Star } from 'lucide-react';
import { Card } from '../../components/ui/card';
import { VIRTUAL_DESK_ITEMS } from './constants';

interface VirtualDeskProps {
  unlockedDeskCount: number;
}

const VirtualDesk: React.FC<VirtualDeskProps> = ({ unlockedDeskCount }) => (
  <Card className="space-y-4">
    <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
      <Star size={20} className="text-accent shrink-0" />
      Virtual Desk
    </h3>
    <p className="text-sm text-fg-muted">Items unlock as you earn achievements.</p>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      {VIRTUAL_DESK_ITEMS.map((item) => {
        const unlocked = unlockedDeskCount >= item.required;
        return (
          <div
            key={item.label}
            title={
              unlocked
                ? item.description
                : `Earn ${item.required} achievement${item.required !== 1 ? 's' : ''} to unlock`
            }
            className="rounded-xl bg-surface-2 px-2 py-3 text-center space-y-1"
          >
            <span
              className={unlocked ? 'block text-2xl' : 'block text-2xl opacity-50'}
              aria-hidden="true"
            >
              {item.emoji}
            </span>
            <span className={unlocked ? 'block text-xs text-fg' : 'block text-xs text-fg-muted'}>
              {unlocked ? 'Unlocked' : `+${item.required}`}
            </span>
          </div>
        );
      })}
    </div>
  </Card>
);

export default VirtualDesk;
