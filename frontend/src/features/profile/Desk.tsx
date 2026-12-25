import { errorText } from '../../lib/errors';
import { useState } from 'react';
import { Card } from '../../components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { LoadFailed } from '../progress';
import { useDesk } from './state/useDesk';
import { ownedItems, place } from './desk.ts';
import DeskItems from './DeskItems';
import { deskGrid, DeskTile } from './DeskPlaces';

export default function Desk() {
  const { query, busy, error, status, save } = useDesk();
  const [menu, setMenu] = useState<number | null>(null);
  const desk = query.data?.desk;

  if (!desk) {
    if (query.isError) {
      return <LoadFailed title="Desk" message={errorText(query.error)} onRetry={() => void query.refetch()} isRetrying={query.isFetching} />;
    }
    return (
      <Card aria-hidden="true" className="space-y-4">
        <div className="h-6 w-24 rounded-full bg-surface-3" />
        <div className={deskGrid}>
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="h-24 rounded-xl bg-surface-3" />)}
        </div>
      </Card>
    );
  }

  const items = ownedItems(desk);
  function choose(index: number, key: string | null) {
    if (!desk || (desk.slots[index]?.key ?? null) === key) return;
    const previous = desk.slots[index];
    const otherIndex = desk.slots.findIndex(item => item?.key === key);
    void save({ slots: place(desk.slots, index, key) }, answer => {
      const item = answer.slots[index];
      if (!item) return `Place ${index + 1} is empty now.`;
      if (item.key === key && previous && otherIndex !== -1 && answer.slots[otherIndex]?.key === previous.key) {
        return `${item.name} and ${previous.name} changed places.`;
      }
      return `${item.name} is on place ${index + 1} now.`;
    });
  }

  return (
    <Card className="space-y-4">
      <h3 className="text-xl font-display font-bold">Desk</h3>
      {error && <p role="alert" className="rounded-xl bg-danger-tint p-3 text-sm text-danger">{error}</p>}
      <div className={deskGrid}>
        {desk.slots.map((item, index) => (
          <DropdownMenu key={index} open={menu === index} onOpenChange={open => {
            if (!open || !busy) setMenu(open ? index : null);
          }}>
            <DropdownMenuTrigger asChild>
              <DeskTile item={item} index={index} aria-disabled={busy} />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-w-64">
              {items.length === 0 && <DropdownMenuLabel>You have no items yet.</DropdownMenuLabel>}
              {items.map(option => {
                const position = desk.slots.findIndex(slot => slot?.key === option.key);
                const location = position === index ? 'Here now' : position === -1 ? '' : `On place ${position + 1}`;
                return (
                  <DropdownMenuItem key={option.key} aria-label={[option.name, location].filter(Boolean).join(' ')} onSelect={() => choose(index, option.key)}>
                    <span aria-hidden="true">{option.emoji}</span>
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{option.name}</span>
                    {location && (
                      <span className="shrink-0 text-xs text-fg-muted">
                        {location}
                      </span>
                    )}
                  </DropdownMenuItem>
                );
              })}
              {item && <DropdownMenuItem onSelect={() => choose(index, null)}>Take it off</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        ))}
      </div>
      <p className="text-sm text-fg-muted">Items are decoration. They cannot be bought and give no advantage.</p>
      <DeskItems desk={desk} busy={busy} onSurprisesChange={on => void save({ surprisesOn: on })} />
      <div role="status" className="sr-only">{status}</div>
    </Card>
  );
}
