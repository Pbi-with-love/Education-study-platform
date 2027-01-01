import { projectPreferences } from './policies/hallPreferences.ts';
import { AppError } from '../../platform/appError.ts';
import type { Database, Pool } from '../../platform/db.ts';
import type { config as settings } from '../../platform/config.ts';
import { createOnboardingService, type ActiveTopics } from './services/onboarding.ts';
import { createTokens } from './cache/tokens.ts';
import { createHttp } from './routes/http.ts';
import { accountAge, createAuthRepository } from './repositories/repository.ts';
import { isEstablished } from './policies/policy.ts';
import { assertUsable, createAuthService } from './services/service.ts';
import { createProfileService } from './services/profile.ts';
import { createPasswords } from './services/passwords.ts';
import { createAccountService, type AccountPorts } from './services/account.ts';
import { createHallPreferences, type HallPreferenceVersions } from './services/hallPreferences.ts';
export { defaultAvatarUrl, type PublicProfile } from './services/profile.ts';
export function createIdentityModule({
  pool, logger,
  config,
  ensureRedis,
  activeTopics = async () => new Map(),
  account = {},
  hallVersions, appearanceChanged, renamed,
}: {
  account?: AccountPorts;
  hallVersions?: HallPreferenceVersions;
  appearanceChanged?: (userId: string, tx: Database) => Promise<(() => void) | undefined>;
  renamed?: (userId: string) => Promise<void>;
  pool: Pool; logger?: import('../../platform/logger.ts').Logger;
  activeTopics?: ActiveTopics;
  config: typeof settings;
  ensureRedis: Parameters<typeof createTokens>[0]['ensureRedis'];
}) {
  const repo = createAuthRepository(pool);
  const passwords = createPasswords(logger);
  const auth = createAuthService({ logger, repo, tokens: createTokens({ config, ensureRedis }), passwords });
  const profile = createProfileService(repo, renamed);
  const onboarding = createOnboardingService(repo, activeTopics);
  const accounts = createAccountService({ repo, passwords, logger, ...account });
  const hallPreferences = hallVersions && createHallPreferences(repo, hallVersions, logger, appearanceChanged);
  return {
    hallPreferences,
    async seatedLooks(ids: string[], tx: Database) {
      const rows = new Map((await repo.within(tx).seatedAppearances(ids)).map(row => [row.user_id, row]));
      return new Map(ids.map(id => {
        const row = rows.get(id);
        return [id, projectPreferences({
          visibility: null, visibilityRevision: 0, catalogVersion: row?.catalog_version ?? 1,
          appearance: row?.appearance, appearanceRevision: Number(row?.appearance_revision ?? 0),
        }).look];
      }));
    },
    setSuggested: repo.setSuggested,
    matchProfiles(ids: string[], tx?: Database, madeAt?: string) {
      return (tx ? repo.within(tx) : repo).matchProfiles(ids,madeAt);
    },
    matchCandidates(q: Parameters<typeof repo.matchCandidates>[0], tx?: Database) {
      return (tx ? repo.within(tx) : repo).matchCandidates(q);
    },
    async checkEntryAccount(userId: string, tx?: Database, lock = !!tx) {
      const row = await (tx ? repo.within(tx) : repo).entryAccount(userId, lock);
      if (!row) throw new AppError('UNAUTHENTICATED');
      assertUsable(row);
    },
    async publicNames(ids: string[], tx?: Database) {
      const rows = await (tx ? repo.within(tx) : repo).publicNames(ids);
      return new Map(rows.map(row => [row.user_id, row.display_name]));
    },
    async suspendedIds(ids: string[], tx?: Database) {
      const rows = await (tx ? repo.within(tx) : repo).suspendedIds(ids);
      return new Set(rows.map(row => row.id));
    },
    async requireAccount(userId: string, tx: Database) {
      if (!(await repo.within(tx).keepAccount(userId)).rowCount) throw new AppError('UNAUTHENTICATED');
    },
    async notificationSettings(userIds: string[], tx?: Database) {
      const { rows } = await (tx ? repo.within(tx) : repo).notificationPreferences(userIds);
      return new Map(rows.map(row => [row.user_id, row.preferences]));
    },
    async saveNotificationSettings(userId: string, partial: Record<string, boolean | undefined>) {
      await repo.saveNotificationPreferences(userId, partial);
    },
    topicIds: onboarding.topicIds,
    ...createHttp(auth, { ...profile, onboarding }, config.nodeEnv === 'production', ensureRedis, logger, accounts, hallPreferences),
    authenticateSocket: auth.authenticateSocket,
    close: passwords.close,
    publicProfiles: profile.publicProfiles,
    ownProfile: profile.ownProfile,
    timeZone: profile.timeZone,
    userIds: profile.userIds,
    findByUsername: profile.findByUsername,
  };
}
export type Identity = ReturnType<typeof createIdentityModule>;
export type OwnProfile = Awaited<ReturnType<Identity['ownProfile']>>;
export { suspensionTarget, setSuspension, lockAdmins, countAdmins, systemRole, setSystemRole, findUsers, accountByEmail } from './repositories/repository.ts';
export { isEstablished } from './policies/policy.ts';
export async function countsAsEstablished(userId: string, tx: Database) {
  const { createdAt, now } = await accountAge(userId, tx);
  return isEstablished(createdAt, now);
}
