import type { Share } from '@nexus/contracts';
import { Badge, rarityVariant } from '../../components/ui/badge';
import { formatDateLabel } from '../../lib/date';
import { counted, formatMinutes } from '../progress';

export function ShareCard({ share, page = false }: { share: Share; page?: boolean }) {
  const Title = page ? 'h1' : 'h3';
  const values = [
    ['Study time', share.studyMinutes === null ? null : formatMinutes(share.studyMinutes)],
    ['Focus time', share.focusMinutes === null ? null : formatMinutes(share.focusMinutes)],
    ['Streak', share.streakDays === null ? null : counted(share.streakDays, 'day')],
  ];
  return (
    <div className={`min-w-0 [overflow-wrap:anywhere] ${page ? 'space-y-4' : 'space-y-2'}`}>
      <Title className="text-xl font-display font-bold">{share.name ?? 'A learner'} on Nexus</Title>
      {share.badges.length > 0 && (
        <ul className="divide-y divide-line">
          {share.badges.map((badge, index) => (
            <li key={index} className="flex flex-wrap items-start justify-between gap-2 py-2 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="font-bold">{badge.name}</p>
                <p className="text-sm text-fg-muted">{badge.description}</p>
              </div>
              <Badge variant={rarityVariant(badge.rarity)}>{badge.rarity}</Badge>
            </li>
          ))}
        </ul>
      )}
      {values.some(([, value]) => value !== null) && (
        <dl className="space-y-2 text-sm">
          {values.map(([label, value]) => value === null ? null : (
            <div key={label} className="flex flex-wrap justify-between gap-2">
              <dt>{label}</dt>
              <dd className="font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-xs text-fg-muted">As of {formatDateLabel(share.asOf + 'T12:00:00')}. Measured by Nexus in study rooms.</p>
    </div>
  );
}
