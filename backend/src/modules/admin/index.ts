import type { Pool } from '../../platform/db.ts';
import { createAdminService, changeRole } from './services/service.ts';
import { createAdminRoutes } from './routes/http.ts';
export { exportData } from './repositories/repository.ts';

export function createAdminModule(...args: Parameters<typeof createAdminService>) {
  return createAdminRoutes(createAdminService(...args));
}

export function grantAdmin(pool: Pool, email: string) {
  return changeRole(pool,{actor:null,email});
}
export { hasPass } from './services/service.ts';
