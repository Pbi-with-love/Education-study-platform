import type { Pool } from '../../platform/db.ts';
import type { config as settings } from '../../platform/config.ts';
import { createOnboardingService, type ActiveTopics } from './onboarding.ts';
import { createTokens } from './tokens.ts';
import { createHttp } from './http.ts';
import { createAuthRepository } from './repository.ts';
import { createAuthService } from './service.ts';
import { createProfileService } from './profile.ts';
import { createPasswords } from './passwords.ts';
export { defaultAvatarUrl, type PublicProfile } from './profile.ts';
export function createIdentityModule({
  pool,
  config,
  ensureRedis,
  activeTopics = async () => new Map(),
}: {
  pool: Pool;
  activeTopics?: ActiveTopics;
  config: typeof settings;
  ensureRedis: Parameters<typeof createTokens>[0]['ensureRedis'];
}) {
  const repo = createAuthRepository(pool);
  const passwords = createPasswords();
  const auth = createAuthService({ repo, tokens: createTokens({ config, ensureRedis }), passwords });
  const profile = createProfileService(repo);
  const onboarding = createOnboardingService(repo, activeTopics);
  return {
    topicIds: onboarding.topicIds,
    ...createHttp(auth, { ...profile, onboarding }, config.nodeEnv === 'production', ensureRedis),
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
