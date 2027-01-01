import { isDeepStrictEqual } from 'node:util';
import { avatarAppearanceSchema, type AvatarAppearance, type HallPreferences } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';

export type HallPreferenceRow = {
  catalogVersion: number;
  appearance: unknown;
  appearanceRevision: number;
};

type Preferences = Pick<HallPreferences, 'look'>;
export type PreferenceChange = {
  expectedRevision: number;
  appearance: AvatarAppearance;
};

const defaultAppearance = avatarAppearanceSchema.parse({
  skin: 1, face: 'A', hair: 'Tousled', top: 'Sweater', topColor: 'rust',
  bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Headphones'],
});

export function projectPreferences(row: HallPreferenceRow): Preferences {
  return {
    look: {
      catalogVersion: 1,
      revision: row.appearanceRevision,
      appearance: (row.catalogVersion === 1 ? avatarAppearanceSchema.safeParse(row.appearance).data : undefined)
        ?? defaultAppearance,
    },
  };
}

export function changePreference(row: HallPreferenceRow, change: PreferenceChange) {
  if (change.expectedRevision !== row.appearanceRevision) throw stalePreference();
  if (isDeepStrictEqual(change.appearance, projectPreferences(row).look.appearance)) return row;
  return { ...row, catalogVersion: 1, appearance: change.appearance, appearanceRevision: row.appearanceRevision + 1 };
}

function stalePreference() {
  return new AppError('INVALID_STATE', 'Hall preferences changed. Reload and try again.', 409);
}
