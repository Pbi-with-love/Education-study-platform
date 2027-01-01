import type { AppearanceChange, AvatarAppearance, AvatarBody, DressPlan } from './types';
import { SHAPES, WARDROBE } from './wardrobe';

const TONES = ['', '_s', '_b', '_l'] as const;

function two(a: string, b: string): Record<string, string> {
  return { [a]: b, [`${a}_dk`]: `${b}_dk` };
}

/** Clones an appearance object safely without mutating the source. */
export function cloneAppearance(appearance: AvatarAppearance): AvatarAppearance {
  return {
    ...appearance,
    acc: [...(appearance.acc ?? [])],
  };
}

/** Accessories currently visible after applying active skin compatibility rules. */
export function wornAccessories(appearance: AvatarAppearance): string[] {
  const blocked = appearance.set ? WARDROBE.sets[appearance.set]?.off ?? [] : [];
  return (appearance.acc ?? []).filter((item) => !blocked.includes(item));
}

/** Accessories displaced by the currently active skin. */
export function disabledAccessories(appearance: AvatarAppearance): string[] {
  return appearance.set && WARDROBE.sets[appearance.set]
    ? [...WARDROBE.sets[appearance.set].off]
    : [];
}

/** Compatibility explanation for the active skin, if any accessories are displaced. */
export function compatibilityNote(appearance: AvatarAppearance): string | null {
  return appearance.set ? WARDROBE.sets[appearance.set]?.why ?? null : null;
}

/** Applies one editor change while preserving base clothes and displaced accessories. */
export function applyAppearanceChange(
  appearance: AvatarAppearance,
  change: AppearanceChange,
): AvatarAppearance {
  const next = cloneAppearance(appearance);

  switch (change.kind) {
    case 'set': {
      next.set = change.value || undefined;
      if (next.set) {
        next.way = 0;
        next.cut = 0;
      }
      return next;
    }
    case 'way': {
      next.way = change.value;
      return next;
    }
    case 'cut': {
      next.cut = change.value;
      return next;
    }
    case 'top': {
      next.top = change.value;
      next.set = undefined;
      return next;
    }
    case 'topColor': {
      next.topColor = change.value;
      next.set = undefined;
      return next;
    }
    case 'bottom': {
      next.bottom = change.value;
      next.set = undefined;
      return next;
    }
    case 'bottomColor': {
      next.bottomColor = change.value;
      next.set = undefined;
      return next;
    }
    case 'hair': {
      next.hair = change.value;
      return next;
    }
    case 'hairColor': {
      next.hairColor = change.value;
      return next;
    }
    case 'tips': {
      next.tips = change.value || undefined;
      return next;
    }
    case 'skin': {
      next.skin = change.value;
      return next;
    }
    case 'face': {
      next.face = change.value;
      return next;
    }
    case 'body': {
      next.body = change.value;
      return next;
    }
    case 'shoes': {
      next.shoes = change.value;
      return next;
    }
    case 'packColor': {
      next.packColor = change.value;
      return next;
    }
    case 'hatColor': {
      next.hatColor = change.value;
      return next;
    }
    case 'toggleAcc': {
      const idx = next.acc.indexOf(change.value);
      if (idx >= 0) {
        next.acc.splice(idx, 1);
      } else {
        next.acc.push(change.value);
      }
      return next;
    }
  }
}

/** Linear-light RGB multiplier for dyed hair tips relative to the base hair colour. */
export function computeTipsMultiplier(appearance: AvatarAppearance): [number, number, number] | null {
  if (!appearance.tips) return null;
  const baseEntry = WARDROBE.hairColor[appearance.hairColor ?? 'hair_black'];
  const tipEntry = WARDROBE.hairColor[appearance.tips];
  if (!baseEntry || !tipEntry) return null;

  const toLinear = (hex: string): [number, number, number] => {
    const ch = [0, 2, 4].map((offset) => {
      const srgb = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
    return [ch[0], ch[1], ch[2]];
  };

  const base = toLinear(baseEntry[1]);
  const tip = toLinear(tipEntry[1]);
  return [tip[0] / base[0], tip[1] / base[1], tip[2] / base[2]];
}

/** Resolves the exact 3D mesh parts, palette swatch remaps, hand overrides and tip tint. */
export function resolveDressPlan(appearance: AvatarAppearance): DressPlan {
  const skinSet = appearance.set ? WARDROBE.sets[appearance.set] : undefined;
  const acc = wornAccessories(appearance);
  const hairCol = appearance.hairColor ?? 'hair_black';
  const clothes = skinSet
    ? ['Skin_' + (skinSet.cuts ? skinSet.cuts[appearance.cut ?? 0]?.[1] ?? appearance.set : appearance.set)]
    : ['Top_' + appearance.top, 'Bottom_' + appearance.bottom, 'Shoes'];

  const hairSuffix = skinSet?.head ?? (acc.includes('Beanie') ? '_Hat' : '');
  const parts = [
    'Head',
    'Face_' + (appearance.face ?? 'A'),
    'Hair_' + appearance.hair + hairSuffix,
    'Hands',
    ...clothes,
    ...acc.map((item) => 'Acc_' + item),
  ].map((part) => 'Avatar_' + part);

  const wayEntry = skinSet?.ways[appearance.way ?? 0] ?? skinSet?.ways[0];
  const paint: Record<string, string> = skinSet && wayEntry
    ? Object.assign({}, ...Object.entries(wayEntry[1]).map(([a, b]) => two(a, b)))
    : {
        ...two('rust', appearance.topColor),
        ...two('charcoal', appearance.bottomColor),
        shoe_green: appearance.shoes ?? 'shoe_green',
      };

  const skinSwaps = Object.fromEntries(
    TONES.map((suffix) => ['skin1' + suffix, `skin${appearance.skin}${suffix}`]),
  );

  const rawSwap: Record<string, string> = {
    ...paint,
    hair_black: hairCol,
    brow: WARDROBE.hairColor[hairCol]?.[2] ?? 'hair_black',
    ...skinSwaps,
    ...two('pack', appearance.packColor ?? 'pack'),
    ...two('beanie', appearance.hatColor ?? 'beanie'),
  };

  const swap = Object.fromEntries(
    Object.entries(rawSwap).filter(([fromKey, toKey]) => fromKey !== toKey),
  );

  const hands = skinSet?.hands
    ? Object.fromEntries(TONES.map((suffix) => ['skin1' + suffix, skinSet.hands!]))
    : null;

  return {
    parts,
    swap,
    body: appearance.body ?? 'Regular',
    hands,
    tips: computeTipsMultiplier(appearance),
  };
}

/** Optional GLB pack basenames (without extension) needed beyond avatar.glb. */
export function requiredPackFiles(appearance: AvatarAppearance): string[] {
  const skinSet = appearance.set ? WARDROBE.sets[appearance.set] : undefined;
  const setFile = skinSet ? `skin_${appearance.set}` : null;
  const hairFile = WARDROBE.hairNear[appearance.hair]
    ? `hair_${appearance.hair}`
    : skinSet?.head === '_Hood'
      ? 'hair_Hood'
      : null;

  return [setFile, hairFile].filter((file): file is string => Boolean(file));
}

/** Base-bundle-only fallback appearance shown while optional packs load. */
export function plainFallbackAppearance(appearance: AvatarAppearance): AvatarAppearance {
  return {
    ...appearance,
    acc: [...(appearance.acc ?? [])],
    set: undefined,
    hair: WARDROBE.hairNear[appearance.hair] ?? appearance.hair,
  };
}

/** Rest-pose body shaping across torso, arms and legs; hats/hoods stay head-sized. */
export function shapeVertices(
  p: Float32Array,
  body: AvatarBody,
  from = 0,
  to = p.length,
): void {
  const k = SHAPES[body];
  const smoothstep = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  for (let i = from; i < to; i += 3) {
    const x = p[i];
    const z = p[i + 1];
    const y = -p[i + 2];
    const sg = Math.sign(x);
    const ax = Math.abs(x);
    const s = (ax - 0.143) * 0.5 - (z - 0.988) * 0.8660254;
    const arm = smoothstep(0.02, 0.08, s) * smoothstep(0.13, 0.17, ax) * smoothstep(0.5, 0.6, z);
    const leg = 1 - smoothstep(0.5, 0.64, z);
    const headKeep = 1 - smoothstep(1.09, 1.15, z);

    const dx = headKeep * k.w * Math.min(ax, 0.15) * (1 - leg) * (1 - smoothstep(0.1, 0.34, s) * arm);
    const dy = headKeep * k.d * Math.min(0.12, Math.max(-0.12, y - 0.005)) * (1 - arm) * (1 - leg);
    const cx = 0.143 + 0.5 * s;
    const cz = 0.988 - 0.8660254 * s;

    p[i] = x + sg * (dx + arm * k.arm * (ax - cx) + leg * k.leg * (ax - 0.082) * Math.min(1, ax / 0.05));
    p[i + 2] = -(y + dy + arm * k.arm * (y - 0.01) + leg * k.leg * (y - 0.008));
    p[i + 1] = z + arm * k.arm * (z - cz);
  }
}

/** Presses a subtle headband groove into tall hairstyles when headphones are worn. */
export function grooveHeadphoneHair(p: Float32Array, from = 0, to = p.length): void {
  for (let i = from; i < to; i += 3) {
    const dx = p[i];
    const dy = p[i + 1] - 1.234;
    const r = Math.hypot(dx / 0.22, dy / 0.246);
    const t = Math.min(1, Math.max(0, (Math.abs(p[i + 2] + 0.018) - 0.034) / 0.032));
    const k = 1 - t * t * (3 - 2 * t);
    if (k > 0 && r > 1) {
      const q = 1 + (1 / r - 1) * k;
      p[i] = dx * q;
      p[i + 1] = 1.234 + dy * q;
    }
  }
}

/** Compares two appearances using canonical defaults so dirty tracking is deterministic. */
export function appearancesEqual(a: AvatarAppearance, b: AvatarAppearance): boolean {
  const normSetA = a.set || undefined;
  const normSetB = b.set || undefined;
  const accA = [...new Set(a.acc ?? [])].sort();
  const accB = [...new Set(b.acc ?? [])].sort();

  return (
    a.skin === b.skin &&
    a.face === b.face &&
    a.hair === b.hair &&
    (a.hairColor ?? 'hair_black') === (b.hairColor ?? 'hair_black') &&
    (a.tips || undefined) === (b.tips || undefined) &&
    a.top === b.top &&
    a.topColor === b.topColor &&
    a.bottom === b.bottom &&
    a.bottomColor === b.bottomColor &&
    (a.body ?? 'Regular') === (b.body ?? 'Regular') &&
    (a.shoes ?? 'shoe_green') === (b.shoes ?? 'shoe_green') &&
    (a.packColor ?? 'pack') === (b.packColor ?? 'pack') &&
    (a.hatColor ?? 'beanie') === (b.hatColor ?? 'beanie') &&
    normSetA === normSetB &&
    (normSetA ? (a.cut ?? 0) === (b.cut ?? 0) : true) &&
    (normSetA ? (a.way ?? 0) === (b.way ?? 0) : true) &&
    accA.length === accB.length &&
    accA.every((item, idx) => item === accB[idx])
  );
}
