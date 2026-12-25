import { errorText } from '../../lib/errors';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { Card } from '../../components/ui/card';
import { Switch } from '../../components/ui/switch';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { LoadFailed } from '../progress';
import { useDesk } from './state/useDesk';
import { ownedItems, place } from './desk.ts';
import DeskItems from './DeskItems';
import { deskGrid, DeskTile } from './DeskPlaces';

export default function Desk() {
  const { query, busy, error, status, save } = useDesk();
  const [menu, setMenu] = useState<number | null>(null);
  const [deskBeforeSave, setDeskBeforeSave] = useState(query.data?.desk);
  const visibilityDescription = useId();
  const desk = busy ? deskBeforeSave : query.data?.desk;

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
  function saveDesk(...args: Parameters<typeof save>) {
    if (busy) return;
    // A GET that finishes before the write answers cannot replace the displayed desk.
    setDeskBeforeSave(desk);
    void save(...args);
  }

  function choose(index: number, key: string | null) {
    if (!desk || (desk.slots[index]?.key ?? null) === key) return;
    const previous = desk.slots[index];
    const otherIndex = desk.slots.findIndex(item => item?.key === key);
    saveDesk({ slots: place(desk.slots, index, key) }, answer => {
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
      <div>
        <h3 className="text-xl font-display font-bold">Desk</h3>
        <div role="status" className="sr-only">{status}</div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-danger-tint p-3 text-sm text-danger">{error}</p>}
      <div className={deskGrid}>
        {desk.slots.map((item, index) => (
          <DropdownMenu key={index} open={menu === index} onOpenChange={open => {
            if (!open || !busy) setMenu(open ? index : null);
          }}>
            <DropdownMenuTrigger asChild>
              <DeskTile item={item} index={index} aria-disabled={busy} />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-w-64" collisionPadding={16}>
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
      <DeskItems desk={desk} busy={busy} onSurprisesChange={on => saveDesk({ surprisesOn: on })} />
      <section className="space-y-2 border-t border-line pt-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-bold">Show my desk on my page</h4>
          <Switch
            label="Show my desk on my page"
            checked={desk.isVisible}
            aria-disabled={busy}
            aria-describedby={visibilityDescription}
            onCheckedChange={isVisible => saveDesk({ isVisible })}
          />
        </div>
        <p id={visibilityDescription} className="text-sm text-fg-muted">
          Everyone with an account can see the six places, except people you don't let follow you. They don't see your other items or when you got them. It shows only while you share at least one thing.
        </p>
        <Link to="/settings#sharing" className="inline-flex min-h-11 items-center rounded-lg text-sm underline hover:text-primary active:text-fg-muted">
          What I share
        </Link>
      </section>
    </Card>
  );
}
