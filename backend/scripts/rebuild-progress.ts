import { config } from '../src/platform/config.ts';
import { createContainer } from '../src/main/container.ts';

const container = createContainer(config);
try {
  console.log('Rebuilt the progress of ' + await container.rebuildProgress() + ' users');
} catch (error) {
  const { code, message, syscall } = error as NodeJS.ErrnoException;
  // Network and sign-in errors name the host or the user, so only their code is shown.
  const sensitive = syscall || code?.startsWith('28') || error instanceof AggregateError;
  console.error('Rebuild failed:', (sensitive ? code : message || code) || 'Unknown error');
  process.exitCode = 1;
} finally {
  await container.closeStores();
}
