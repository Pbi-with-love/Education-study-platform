import type { HallAvatarAppearance, HallSampleLayout } from './types';

export const HALL_LIGHT = {
  sun: 14,
  sunColor: [1, 0.79, 0.49] as const,
  dir: [0.8, -0.47, 0.34] as const,
  lmScale: 4.0,
  amb: [1.36, 1.5, 1.9] as const,
  garden: 1.5,
  sat: 0.84,
  glow: [3.4, 2.5, 1.35] as const,
  exposure: 0.64,
};

export const HALL_ASSET_PATHS = {
  hall: 'hall.glb',
  lightmap: 'hall_light.webp',
  env: 'hall_env.hdr',
  probes: 'probes.json',
  avatar: 'avatar.glb',
  palette: 'palette.json',
} as const;

export const DEFAULT_HALL_LAYOUT: HallSampleLayout = {
  subject: 'Languages',
  tables: {
    T1: 'English Club',
    T2: 'IELTS Reading',
    T3: 'French for Two',
    T4: 'Kanji a Day',
    T5: 'Spanish Hour',
    T6: 'Deutsch A2',
    T7: 'Korean Basics',
    T8: 'Quiet Table',
  },
  spawn: [-0.1, -6.3, 180] as const,
  views: {
    hero: {
      eye: [0.28, -10.62, 1.9],
      look: [-0.58, 2.0, 0.6],
      fov: 45,
    },
    heroPhone: {
      eye: [0.28, -10.62, 2.05],
      look: [-1.3, 0.0, 0.75],
      fov: 62,
    },
  },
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
