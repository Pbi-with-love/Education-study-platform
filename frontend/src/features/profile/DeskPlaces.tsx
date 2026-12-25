import type { DeskItem, Slots } from '@nexus/contracts';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/utils';

export const deskGrid = 'grid grid-cols-3 gap-2';
const tileClass = 'flex min-h-24 min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-surface-2 p-2 text-center text-xs [overflow-wrap:anywhere]';

function PlaceContents({ item }: { item: DeskItem | null }) {
  return item ? (
    <>
      <span className="text-2xl" aria-hidden="true">{item.emoji}</span>
      <span className="w-full">{item.name}</span>
    </>
  ) : <span className="text-fg-muted">Empty</span>;
}

export function DeskTile({ item, index, className, ...props }: ComponentProps<'button'> & {
  item: DeskItem | null;
  index: number;
}) {
  return (
    <button
      type="button"
      aria-label={`Place ${index + 1} of 6: ${item?.name ?? 'empty'}`}
      className={cn(tileClass, 'aria-[disabled=false]:hover:bg-surface-2-hover aria-[disabled=false]:active:bg-surface-2-active', className)}
      {...props}
    >
      <PlaceContents item={item} />
    </button>
  );
}

export default function DeskPlaces({ slots }: { slots: Slots }) {
  return (
    <div className={deskGrid}>
      {slots.map((item, index) => (
        <div key={index} className={tileClass} aria-hidden={!item || undefined}>
          <PlaceContents item={item} />
        </div>
      ))}
    </div>
  );
}
