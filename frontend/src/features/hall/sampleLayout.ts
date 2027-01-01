import type { HallAvatarAppearance, HallSampleLayout } from './types';

export const HALL_ASSET_PATHS = {
  hall: 'hall.glb',
  lightmap: 'hall_light.webp',
  env: 'hall_env.hdr',
  probes: 'probes.json',
  avatar: 'avatar.glb',
  palette: 'palette.json',
} as const;

export const DEFAULT_HALL_LAYOUT: HallSampleLayout = {
  subject: 'Reading Hall',
  tables: {},
};

export const DEFAULT_LOCAL_AVATAR: HallAvatarAppearance = {
  skin: 1,
  face: 'A',
  hair: 'Tousled',
  hairColor: 'hair_black',
  top: 'Sweater',
  topColor: 'rust',
  bottom: 'Trousers',
  bottomColor: 'charcoal',
  body: 'Regular',
  acc: ['Headphones', 'Backpack'],
};
