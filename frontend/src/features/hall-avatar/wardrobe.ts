import type { AvatarAppearance, AvatarBody, AvatarFace } from './types';

const HASH = String.fromCharCode(35);

/** Formats a bare 6-character hex string as a CSS colour string. */
export const toCssHex = (hex: string): string => `${HASH}${hex}`;

export type HairColorGroup = 'Natural' | 'Bold';

export interface SkinSetDefinition {
  name: string;
  note: string;
  head?: '_Hat' | '_Hood';
  off: string[];
  why?: string;
  hands?: string;
  cuts?: Array<[string, string]>;
  ways: Array<[string, Record<string, string>, string]>;
}

export interface LabelledOption<T> {
  value: T;
  label: string;
}

export interface SwatchOption<T> extends LabelledOption<T> {
  hex: string;
}

export interface WardrobeCatalog {
  sets: Record<string, SkinSetDefinition>;
  hair: Record<string, string>;
  hairNear: Record<string, string>;
  hairColor: Record<string, [string, string, string, HairColorGroup]>;
  skinTones: Array<SwatchOption<number>>;
  faces: Array<LabelledOption<AvatarFace>>;
  bodies: Array<LabelledOption<AvatarBody>>;
  tops: Array<LabelledOption<string>>;
  topColors: Array<SwatchOption<string>>;
  bottoms: Array<LabelledOption<string>>;
  bottomColors: Array<SwatchOption<string>>;
  accessories: Array<LabelledOption<string>>;
}

export const WARDROBE: WardrobeCatalog = {
  sets: {
    AoDai: {
      name: 'Áo dài',
      note: 'Long tunic, silk trousers, khăn đóng',
      head: '_Hat',
      off: ['Beanie'],
      ways: [
        ['Indigo', {}, '3A4F8C'],
        ['School white', { indigo: 'silk' }, 'F5EEE1'],
        ['Lotus pink', { indigo: 'lotus', khan: 'khan_rose' }, 'E09AA4'],
      ],
      why: 'The khăn đóng takes the place of a beanie.',
    },
    Academy: {
      name: 'Academy uniform',
      note: 'Blazer with crest, shirt and tie or bow',
      cuts: [
        ['Trousers and tie', 'Academy'],
        ['Skirt and bow', 'AcademySkirt'],
      ],
      ways: [
        ['Navy', {}, '33456B'],
        ['Wine', { blazer: 'wine', flannel: 'sand', tie: 'blazer' }, '7C3543'],
        ['Forest', { blazer: 'forest', flannel: 'sand' }, '2C5240'],
      ],
      off: [],
    },
    Scholar: {
      name: 'Scholar',
      note: 'Long robe, shoulder cape, satchel with a scroll',
      off: ['Backpack'],
      ways: [
        ['Teal', {}, '2F6470'],
        ['Plum', { robe: 'plum' }, '684669'],
        ['Ink blue', { robe: 'ink' }, '3F4C78'],
      ],
      why: 'The satchel takes the place of a backpack.',
    },
    Astronaut: {
      name: 'Astronaut',
      note: 'Chunky suit, visor up, life-support pack',
      head: '_Hood',
      off: ['Beanie', 'Headphones', 'Backpack'],
      hands: 'suit_dk',
      ways: [
        ['Orange trim', {}, 'F0ECE5'],
        ['Sky blue', { suit: 'sky_suit', signal: 'blazer' }, '9DBFD3'],
        ['Lilac', { suit: 'lilac', signal: 'plum' }, 'B9A6CE'],
      ],
      why: 'The helmet and life-support pack take the place of headphones, beanie and backpack.',
    },
    Cat: {
      name: 'Cat onesie',
      note: 'Hood with ears, paws and a tail',
      head: '_Hood',
      off: ['Beanie', 'Headphones'],
      ways: [
        ['Ginger', {}, 'E09A55'],
        ['Grey tabby', { cat: 'cat_grey' }, 'A8A4A2'],
        ['Night', { cat: 'cat_night' }, '4B4753'],
      ],
      why: 'The hood takes the place of headphones and beanie.',
    },
    Raincoat: {
      name: 'Raincoat',
      note: 'Hood down, toggles, rubber boots',
      ways: [
        ['Sunny yellow', {}, 'EFB934'],
        ['Sea blue', { rain: 'rain_sea', welly: 'rain' }, '4B90AC'],
        ['Poppy red', { rain: 'rain_poppy', welly: 'forest' }, 'D0523D'],
      ],
      off: [],
    },
    Gardener: {
      name: 'Gardener',
      note: 'Dungarees, rolled sleeves, gloves and a straw hat',
      head: '_Hat',
      off: ['Beanie', 'Headphones'],
      hands: 'glove',
      ways: [
        ['Denim', {}, '4C6078'],
        ['Olive', { denim: 'olive', shirt: 'mustard' }, '6F7048'],
        ['Berry', { denim: 'berry', wine: 'forest' }, '8E3547'],
      ],
      why: 'The straw hat takes the place of headphones and beanie.',
    },
    Winter: {
      name: 'Winter walk',
      note: 'Puffer jacket, knitted scarf, warm boots',
      ways: [
        ['Ice blue', {}, '8DB5CB'],
        ['Forest', { puff: 'forest', signal: 'mustard' }, '2C5240'],
        ['Berry', { puff: 'berry', signal: 'fleece' }, '8E3547'],
      ],
      off: [],
    },
  },
  hair: {
    Tousled: 'Tousled',
    Curly: 'Curly',
    Bob: 'Bob',
    Bun: 'Bun',
    Long: 'Long',
    Crop: 'Crop',
    Ponytail: 'Ponytail',
    Braids: 'Twin braids',
    Afro: 'Afro',
    TwoBlock: 'Two-block',
    Wolf: 'Wolf cut',
    HalfBun: 'Half-up bun',
  },
  hairNear: {
    Ponytail: 'Bun',
    Braids: 'Long',
    Afro: 'Curly',
    TwoBlock: 'Crop',
    Wolf: 'Tousled',
    HalfBun: 'Long',
  },
  hairColor: {
    hair_black: ['Black', '3B2A24', 'hair_black', 'Natural'],
    hair_brown: ['Brown', '5E3824', 'hair_brown', 'Natural'],
    hair_chest: ['Chestnut', '87502F', 'hair_chest', 'Natural'],
    hair_ginger: ['Ginger', 'AE5B2C', 'brow_ginger', 'Natural'],
    hair_blonde: ['Honey blonde', 'CFA05A', 'brow_blonde', 'Natural'],
    hair_grey: ['Ash grey', '8C8580', 'hair_grey', 'Natural'],
    hair_cherry: ['Cherry red', '9C2F39', 'brow_cherry', 'Bold'],
    hair_rose: ['Rose pink', 'D98595', 'brow_rose', 'Bold'],
    hair_violet: ['Violet', '75589C', 'brow_violet', 'Bold'],
    hair_ocean: ['Ocean blue', '3A6A98', 'brow_ocean', 'Bold'],
    hair_mint: ['Mint', '7DB89A', 'brow_mint', 'Bold'],
    hair_snow: ['Snow white', 'D2DEF4', 'brow_snow', 'Bold'],
  },
  skinTones: [
    { value: 1, label: 'Tone 1', hex: 'F2C6A0' },
    { value: 2, label: 'Tone 2', hex: 'E3AC80' },
    { value: 3, label: 'Tone 3', hex: 'C58A5E' },
    { value: 4, label: 'Tone 4', hex: '96603F' },
    { value: 5, label: 'Tone 5', hex: '6B4230' },
  ],
  faces: [
    { value: 'A', label: 'Bright' },
    { value: 'B', label: 'Freckles' },
    { value: 'C', label: 'Calm' },
  ],
  bodies: [
    { value: 'Slim', label: 'Slim' },
    { value: 'Regular', label: 'Regular' },
    { value: 'Broad', label: 'Broad' },
  ],
  tops: [
    { value: 'Sweater', label: 'Sweater' },
    { value: 'Hoodie', label: 'Hoodie' },
    { value: 'Vest', label: 'Shirt and vest' },
    { value: 'Cardigan', label: 'Cardigan' },
  ],
  topColors: [
    { value: 'rust', label: 'Rust', hex: 'A8452C' },
    { value: 'sage', label: 'Sage', hex: '7E9A5B' },
    { value: 'forest', label: 'Forest', hex: '2C5240' },
    { value: 'ecru', label: 'Cream', hex: 'E0CDA9' },
    { value: 'mustard', label: 'Mustard', hex: 'C99530' },
    { value: 'blue', label: 'Blue', hex: '4F7390' },
    { value: 'berry', label: 'Berry', hex: '8E3547' },
  ],
  bottoms: [
    { value: 'Trousers', label: 'Trousers' },
    { value: 'Wide', label: 'Wide leg' },
  ],
  bottomColors: [
    { value: 'charcoal', label: 'Charcoal', hex: '45414A' },
    { value: 'taupe', label: 'Taupe', hex: 'A48F73' },
    { value: 'denim', label: 'Denim', hex: '4C6078' },
    { value: 'olive', label: 'Olive', hex: '6F7048' },
  ],
  accessories: [
    { value: 'Glasses', label: 'Glasses' },
    { value: 'Beanie', label: 'Beanie' },
    { value: 'Headphones', label: 'Headphones' },
    { value: 'Backpack', label: 'Backpack' },
  ],
};

export const SHAPES: Record<AvatarBody, { w: number; d: number; arm: number; leg: number; tall: number }> = {
  Slim: { w: -0.07, d: -0.09, arm: -0.09, leg: -0.06, tall: 0.97 },
  Regular: { w: 0, d: 0, arm: 0, leg: 0, tall: 1 },
  Broad: { w: 0.1, d: 0.17, arm: 0.11, leg: 0.09, tall: 1.02 },
};

export const SHAPED_PART_RE = /Top_|Bottom_|Skin_|Acc_Backpack/;

export const DEFAULT_APPEARANCE: AvatarAppearance = {
  skin: 1,
  face: 'A',
  hair: 'Tousled',
  hairColor: 'hair_black',
  top: 'Sweater',
  topColor: 'rust',
  bottom: 'Trousers',
  bottomColor: 'charcoal',
  acc: ['Headphones'],
  body: 'Regular',
  shoes: 'shoe_green',
  packColor: 'pack',
  hatColor: 'beanie',
};
