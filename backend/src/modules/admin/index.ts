import type { Pool } from '../../platform/db.ts';
import { createAdminService, changeRole } from './service.ts';
import { createAdminRoutes } from './http.ts';
export { exportData } from './repository.ts';

export function createAdminModule(...args: Parameters<typeof createAdminService>) {
  return createAdminRoutes(createAdminService(...args));
}

export function grantAdmin(pool: Pool, email: string) {
  return changeRole(pool,{actor:null,email});
}
export { hasPass } from './service.ts';
