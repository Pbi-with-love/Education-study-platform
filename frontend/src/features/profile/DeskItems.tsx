import type { Desk } from '@nexus/contracts';
import { Switch } from '../../components/ui/switch';
import { formatDateLabel } from '../../lib/date';
import { useId } from 'react';

export default function DeskItems({ desk, busy, onSurprisesChange }: {
  desk: Desk;
  busy: boolean;
  onSurprisesChange: (on: boolean) => void;
}) {
  const descriptionId = useId();
  const { surprises } = desk;
  let description = 'Off. What you found stays yours.';
  if (surprises.on) {
    description = surprises.left === 0 ? 'You have found all of them.' :
      `Once a day, when you complete a focus timer, there is a 1 in ${surprises.oneIn} chance to find an item you don't have yet. ${surprises.left} ${surprises.left === 1 ? 'is' : 'are'} left.`;
  }
  return (
    <>
      <section className="space-y-2 border-t border-line pt-4">
        <h4 className="font-bold">From achievements</h4>
        <ul className="divide-y divide-line">
          {desk.badgeItems.map(item => (
            <li key={item.key} className="flex items-start gap-2 py-2 text-sm">
              <span aria-hidden="true" className={item.isMine ? undefined : 'opacity-50'}>{item.emoji}</span>
              <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${item.isMine ? '' : 'text-fg-muted'}`}>{item.name}</span>
              <span className="shrink-0 text-xs text-fg-muted">
                {item.isMine ? 'Yours' : `With ${item.badgesNeeded} achievement${item.badgesNeeded === 1 ? '' : 's'}`}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-bold">Surprise items</h4>
          <Switch label="Surprise items" checked={surprises.on} onCheckedChange={onSurprisesChange} aria-disabled={busy} aria-describedby={descriptionId} />
        </div>
        <p id={descriptionId} className="text-sm text-fg-muted">{description}</p>
        {surprises.found.length ? (
          <ul className="mt-2 divide-y divide-line">
            {surprises.found.map(item => (
              <li key={item.key} className="flex items-start gap-2 py-2 text-sm">
                <span aria-hidden="true">{item.emoji}</span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.name}</span>
                <span className="shrink-0 text-xs text-fg-muted">Found on {formatDateLabel(item.foundAt)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-fg-muted">None found yet.</p>}
      </section>
    </>
  );
}
