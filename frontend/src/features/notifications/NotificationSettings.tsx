import { useId } from 'react';
import { Card } from '../../components/ui/card';
import { Switch } from '../../components/ui/switch';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';
import { NOTIFICATION_SETTING_ITEMS } from './texts';
import { useNotificationSettings } from './useNotificationSettings';

export function NotificationSettings() {
  const idPrefix = useId();
  const { settings, isError, isFetching, error, pendingTypes, saveError, toggle, refetch } =
    useNotificationSettings();

  return (
    <section
      id="notifications"
      className="grid grid-cols-1 lg:grid-cols-[352px_1fr] gap-4 lg:gap-6 items-start"
    >
      <div>
        <h3 className="text-xl font-display font-bold text-fg">Notifications</h3>
        <p className="text-sm text-fg-muted mt-1 max-w-prose">
          Switched off means you do not get them at all, also not in the list. Nexus sends no email.
        </p>
      </div>

      {isError && !settings ? (
        <LoadFailed
          message={errorText(error)}
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : !settings ? (
        <Card>
          <div aria-hidden="true" className="space-y-4">
            {NOTIFICATION_SETTING_ITEMS.map((item) => (
              <div key={item.type} className="h-11 rounded-xl bg-surface-3" />
            ))}
          </div>
        </Card>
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
            {NOTIFICATION_SETTING_ITEMS.map((item) => {
              const switchId = `${idPrefix}-${item.type}`;
              const isPending = pendingTypes.has(item.type);

              return (
                <div
                  key={item.type}
                  className="flex items-center justify-between gap-4 py-2 first:pt-0 last:pb-0 min-h-11"
                >
                  <label htmlFor={switchId} className="text-sm font-bold text-fg flex-1">
                    {item.label}
                  </label>
                  <Switch
                    id={switchId}
                    checked={Boolean(settings[item.type])}
                    onCheckedChange={(next) => void toggle(item.type, next)}
                    disabled={isPending}
                    aria-busy={isPending}
                    label={item.label}
                  />
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </section>
  );
}
