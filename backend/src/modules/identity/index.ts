import { AppError } from '../../platform/appError.ts';
import type { Database, Pool } from '../../platform/db.ts';
import type { config as settings } from '../../platform/config.ts';
import { createOnboardingService, type ActiveTopics } from './onboarding.ts';
import { createTokens } from './tokens.ts';
import { createHttp } from './http.ts';
import { createAuthRepository } from './repository.ts';
import { createAuthService } from './service.ts';
import { createProfileService } from './profile.ts';
import { createPasswords } from './passwords.ts';
import { createAccountService, type AccountPorts } from './account.ts';
export { defaultAvatarUrl, type PublicProfile } from './profile.ts';
export function createIdentityModule({
  pool, logger,
  config,
  ensureRedis,
  activeTopics = async () => new Map(),
  account = {},
}: {
  account?: AccountPorts;
  pool: Pool; logger?: import('../../platform/logger.ts').Logger;
  activeTopics?: ActiveTopics;
  config: typeof settings;
  ensureRedis: Parameters<typeof createTokens>[0]['ensureRedis'];
}) {
  const repo = createAuthRepository(pool);
  const passwords = createPasswords(logger);
  const auth = createAuthService({ logger, repo, tokens: createTokens({ config, ensureRedis }), passwords });
  const profile = createProfileService(repo);
  const onboarding = createOnboardingService(repo, activeTopics);
  const accounts = createAccountService({ repo, passwords, logger, ...account });
  return {
    async requireAccount(userId: string, tx: Database) {
      if (!(await repo.within(tx).keepAccount(userId)).rowCount) throw new AppError('UNAUTHENTICATED');
    },
    topicIds: onboarding.topicIds,
    ...createHttp(auth, { ...profile, onboarding }, config.nodeEnv === 'production', ensureRedis, logger, accounts),
    authenticateSocket: auth.authenticateSocket,
    close: passwords.close,
    publicProfiles: profile.publicProfiles,
    ownProfile: profile.ownProfile,
    timeZone: profile.timeZone,
    userIds: profile.userIds,
  };
}
export type Identity = ReturnType<typeof createIdentityModule>;
export type OwnProfile = Awaited<ReturnType<Identity['ownProfile']>>;
export { lockAdmins, countAdmins, systemRole, setSystemRole, findUsers, accountByEmail } from './repository.ts';
