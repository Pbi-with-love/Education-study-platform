import type { Pool } from '../../platform/db.ts';
import { createNotificationRepository } from './repositories/repository.ts';
import { createNotificationService, type NotificationPorts } from './services/service.ts';
import { createHandlers, type HandlerPorts } from './services/handlers.ts';
import { createHttp } from './routes/http.ts';

export function createNotificationsModule({ pool, ...ports }: NotificationPorts & HandlerPorts & { pool: Pool }) {
  const service = createNotificationService({ ...ports, repo: createNotificationRepository(pool) });
  return {
    deliverBoard: service.deliverBoard,
    notificationRoutes: createHttp(service),
    eventHandlers: createHandlers(service, ports),
    exportData: service.exportData,
  };
}
