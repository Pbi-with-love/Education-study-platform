import type { Pool } from '../../platform/db.ts';
import { createNotificationRepository } from './repository.ts';
import { createNotificationService, type NotificationPorts } from './service.ts';
import { createHandlers, type HandlerPorts } from './handlers.ts';
import { createHttp } from './http.ts';

export function createNotificationsModule({ pool, ...ports }: NotificationPorts & HandlerPorts & { pool: Pool }) {
  const service = createNotificationService({ ...ports, repo: createNotificationRepository(pool) });
  return {
    deliverBoard: service.deliverBoard,
    notificationRoutes: createHttp(service),
    eventHandlers: createHandlers(service, ports),
    exportData: service.exportData,
  };
}
