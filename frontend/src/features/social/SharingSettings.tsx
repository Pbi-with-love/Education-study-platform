import { useId } from 'react';
import { Button } from '../../components/ui/button';
import type { ActivityKind } from '@nexus/contracts';
import { Card } from '../../components/ui/card';
import { Switch } from '../../components/ui/switch';
import { LoadFailed } from '../progress';
import { ActionError } from './parts';
import { useSharing } from './state/useSharing';

const SHARING_ITEMS: readonly {
  readonly kind: ActivityKind;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    kind: 'sessions',
    label: 'Study sessions',
    description:
      'Your study and focus minutes and the topic, after a session in a public room has ended. Never which room.',
  },
  {
    kind: 'goals',
    label: 'Goals reached',
    description:
      'How many goals you reached in a session in a public room. Never what they say.',
  },
  {
    kind: 'achievements',
    label: 'Achievements',
    description:
      'Name, rarity and date. Some also count study in private rooms, so the date can show that you studied that day.',
  },
  {
    kind: 'notes',
    label: 'Public notes and posts',
    description:
      "Notes you pinned that are public, and your posts. Everyone signed in can read these anyway; this also puts them in your followers' feed.",
  },
];

const ACTIVITY_ROWS = ['sessions', 'goals', 'achievements', 'notes'];

/** The place of one part of the card while its switches are not there. */
function PartMissing({
  load,
  rows,
}: {
  load: ReturnType<typeof useSharing>['sharingLoad'];
  rows: readonly string[];
}) {
  return load.failed ? (
    <div className="space-y-3 py-3 first:pt-0 last:pb-0">
      <ActionError message={`Could not load this. ${load.message}`} />
      <Button type="button" variant="secondary" disabled={load.isFetching} onClick={load.retry}>
        Try again
      </Button>
    </div>
  ) : (
    <div aria-hidden="true" className="space-y-4 py-3 first:pt-0 last:pb-0">
      {rows.map((row) => (
        <div key={row} className="h-12 rounded-xl bg-surface-3" />
      ))}
    </div>
  );
}

/** Settings section for controlling activity sharing and study-buddy suggestions. */
export function SharingSettings() {
  const idPrefix = useId();
  const {
    sharing,
    buddiesOn,
    rankingOn,
    sharingLoad,
    buddiesLoad,
    rankingLoad,
    pendingKeys,
    saveError,
    toggle,
  } = useSharing();

  const buddiesSwitchId = `${idPrefix}-buddies`;
  const buddiesDescId = `${idPrefix}-buddies-desc`;
  const buddiesPending = pendingKeys.has('buddies');
  const rankingSwitchId = `${idPrefix}-ranking`;
  const rankingDescId = `${idPrefix}-ranking-desc`;
  const rankingPending = pendingKeys.has('ranking');

  return (
    <section
      id="sharing"
      className="grid scroll-mt-[calc(var(--topbar-h)+1rem)] grid-cols-1 lg:grid-cols-[352px_1fr] gap-4 lg:gap-6 items-start"
    >
      <div>
        <h3 className="text-xl font-display font-bold text-fg">What I share</h3>
        <div className="text-sm text-fg-muted mt-2 space-y-2 max-w-prose">
          <p>
            Everything is off until you switch it on. Anyone with a Nexus account can follow you
            without asking. Followers see what you switch on, with your name, from now on and not
            from before.
          </p>
          <p>Switch something off and nobody can load it any more. Your followers stay.</p>
          <p>
            While something is on, everyone with an account can also see how many followers you
            have and how many people you follow.
          </p>
        </div>
      </div>

      {sharingLoad.failed && buddiesLoad.failed && rankingLoad.failed ? (
        <LoadFailed
          message={sharingLoad.message}
          onRetry={() => {
            sharingLoad.retry();
            buddiesLoad.retry();
            rankingLoad.retry();
          }}
          isRetrying={sharingLoad.isFetching || buddiesLoad.isFetching || rankingLoad.isFetching}
        />
      ) : (
        <Card>
          {saveError && (
            <div
              role="alert"
              className="mb-4 rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger"
            >
              {saveError}
            </div>
          )}
          <div className="divide-y divide-line">
            {!sharing ? (
              <PartMissing load={sharingLoad} rows={ACTIVITY_ROWS} />
            ) : (
              SHARING_ITEMS.map((item) => {
                const switchId = `${idPrefix}-${item.kind}`;
                const descId = `${idPrefix}-${item.kind}-desc`;
                const isPending = pendingKeys.has(item.kind);

                return (
                  <div
                    key={item.kind}
                    className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex-1 min-w-0">
                      <label htmlFor={switchId} className="text-sm font-bold text-fg block">
                        {item.label}
                      </label>
                      <p id={descId} className="text-sm text-fg-muted mt-1 max-w-prose">
                        {item.description}
                      </p>
                    </div>
                    <Switch
                      id={switchId}
                      checked={Boolean(sharing[item.kind])}
                      onCheckedChange={(next) => void toggle(item.kind, next)}
                      disabled={isPending}
                      aria-busy={isPending}
                      aria-describedby={descId}
                      label={item.label}
                    />
                  </div>
                );
              })
            )}

            {buddiesOn === undefined ? (
              <PartMissing load={buddiesLoad} rows={['buddies']} />
            ) : (
              <div className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div className="flex-1 min-w-0">
                  <label htmlFor={buddiesSwitchId} className="text-sm font-bold text-fg block">
                    Suggest me to others
                  </label>
                  <div id={buddiesDescId} className="text-sm text-fg-muted mt-1 space-y-1 max-w-prose">
                    <p>
                      Other people who switched this on can see your name and what you have in
                      common: topics you chose, your study level, and the part of the day you both
                      usually study. The part of the day comes only from public rooms, from now on.
                      You get suggestions too.
                    </p>
                    <p>
                      It works while you share at least one thing above, because otherwise nobody
                      could follow you.
                    </p>
                  </div>
                </div>
                <Switch
                  id={buddiesSwitchId}
                  checked={buddiesOn}
                  onCheckedChange={(next) => void toggle('buddies', next)}
                  disabled={buddiesPending}
                  aria-busy={buddiesPending}
                  aria-describedby={buddiesDescId}
                  label="Suggest me to others"
                />
              </div>
            )}

            {rankingOn === undefined ? (
              <PartMissing load={rankingLoad} rows={['ranking']} />
            ) : (
              <div className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div className="flex-1 min-w-0">
                  <label htmlFor={rankingSwitchId} className="text-sm font-bold text-fg block">
                    Ranking among friends
                  </label>
                  <div id={rankingDescId} className="text-sm text-fg-muted mt-1 space-y-1 max-w-prose">
                    <p>
                      Friends who also switched this on can see your name, picture and focus minutes of this week if you are in places 1 to 3. You see theirs. Friends are people who follow each other.
                    </p>
                    <p>
                      Time in all rooms counts, private and group rooms too, from the moment you switch it on and after a session has ended, at most 4 hours a day. The week starts on Monday 00:00 UTC. Friends see only the total, never where. They can tell from it that you studied, also when it was in private.
                    </p>
                    <p>
                      Switch it off and you are gone from it at once; switch it on again and you start at 0. It works on its own, whatever you share above.
                    </p>
                  </div>
                </div>
                <Switch
                  id={rankingSwitchId}
                  checked={rankingOn}
                  onCheckedChange={(next) => void toggle('ranking', next)}
                  disabled={rankingPending}
                  aria-busy={rankingPending}
                  aria-describedby={rankingDescId}
                  label="Ranking among friends"
                />
              </div>
            )}
          </div>
        </Card>
      )}
    </section>
  );
}
