import { useId } from 'react';
import { wornAccessories } from './rules';
import type { AvatarAppearance, AvatarPose } from './types';
import { toCssHex, WARDROBE } from './wardrobe';

export const STAGE_BG = toCssHex('4A5A4C');
const FLOOR_OAK = toCssHex('8B6240');
const RUG_GREEN = toCssHex('4B6A4E');
const CHAIR_WOOD = toCssHex('7C5438');
const CHAIR_CUSHION = toCssHex('4E6C52');
const SHADOW_DARK = toCssHex('1C100A');
const INK_DARK = toCssHex('241B16');
const CREAM_PAGE = toCssHex('F5EEE1');
const SKIN_DEFAULT = toCssHex('F2C6A0');

const TOP_HEX: Record<string, [string, string]> = {
  rust: ['A8452C', '80311E'],
  sage: ['7E9A5B', '5E7541'],
  forest: ['2C5240', '1E3A2D'],
  ecru: ['E0CDA9', 'BCA885'],
  mustard: ['C99530', '9C701E'],
  blue: ['4F7390', '39556C'],
  berry: ['8E3547', '692433'],
};

const BOTTOM_HEX: Record<string, string> = {
  charcoal: '45414A',
  taupe: 'A48F73',
  denim: '4C6078',
  olive: '6F7048',
};

function skinColor(skin: number): string {
  return toCssHex(
    WARDROBE.skinTones.find((t) => t.value === skin)?.hex ?? 'F2C6A0',
  );
}

function hairColors(appearance: AvatarAppearance): { base: string; tips: string } {
  const baseHex = WARDROBE.hairColor[appearance.hairColor ?? 'hair_black']?.[1] ?? '3B2A24';
  const tipHex = appearance.tips
    ? WARDROBE.hairColor[appearance.tips]?.[1] ?? baseHex
    : baseHex;
  return { base: toCssHex(baseHex), tips: toCssHex(tipHex) };
}

function outfitPalette(appearance: AvatarAppearance): {
  primary: string;
  secondary: string;
  bottom: string;
  shoes: string;
} {
  if (appearance.set && WARDROBE.sets[appearance.set]) {
    const way = WARDROBE.sets[appearance.set].ways[appearance.way ?? 0] ?? WARDROBE.sets[appearance.set].ways[0];
    const dotHex = way[2];
    switch (appearance.set) {
      case 'AoDai':
        return {
          primary: toCssHex(dotHex),
          secondary: toCssHex('F0DDA8'),
          bottom: toCssHex('F5EEE1'),
          shoes: toCssHex('2D3856'),
        };
      case 'Academy':
        return {
          primary: toCssHex(dotHex),
          secondary: toCssHex('F5EEE1'),
          bottom: toCssHex((appearance.way ?? 0) === 0 ? '45414A' : 'A48F73'),
          shoes: toCssHex('3B2A24'),
        };
      case 'Scholar':
        return {
          primary: toCssHex(dotHex),
          secondary: toCssHex('A8452C'),
          bottom: toCssHex(dotHex),
          shoes: toCssHex('3B2A24'),
        };
      case 'Astronaut':
        return {
          primary: toCssHex(dotHex),
          secondary: toCssHex('D4692D'),
          bottom: toCssHex(dotHex),
          shoes: toCssHex('58545D'),
        };
      case 'Cat':
        return {
          primary: toCssHex(dotHex),
          secondary: toCssHex('F3DFC1'),
          bottom: toCssHex(dotHex),
          shoes: toCssHex(dotHex),
        };
      case 'Raincoat':
        return {
          primary: toCssHex(dotHex),
          secondary: toCssHex('3B2A24'),
          bottom: toCssHex('4C6078'),
          shoes: toCssHex((appearance.way ?? 0) === 0 ? '2D4356' : dotHex),
        };
      case 'Gardener':
        return {
          primary: toCssHex(dotHex),
          secondary: toCssHex((appearance.way ?? 0) === 1 ? 'C99530' : 'F5EEE1'),
          bottom: toCssHex(dotHex),
          shoes: toCssHex('5E3824'),
        };
      case 'Winter':
        return {
          primary: toCssHex(dotHex),
          secondary: toCssHex('D0523D'),
          bottom: toCssHex('45414A'),
          shoes: toCssHex('6E4730'),
        };
    }
  }

  const topPair = TOP_HEX[appearance.topColor] ?? TOP_HEX.rust;
  const botHex = BOTTOM_HEX[appearance.bottomColor] ?? BOTTOM_HEX.charcoal;
  const shoeHex = appearance.shoes === 'shoe_grey' ? '7C7880' : '2C5240';
  return {
    primary: toCssHex(topPair[0]),
    secondary: toCssHex(topPair[1]),
    bottom: toCssHex(botHex),
    shoes: toCssHex(shoeHex),
  };
}

function HairBackSvg({
  hair,
  base,
  tips,
  gradientId,
  cx = 120,
  cy = 96,
}: {
  hair: string;
  base: string;
  tips: string;
  gradientId: string;
  cx?: number;
  cy?: number;
}) {
  const fill = base === tips ? base : `url(#${gradientId})`;
  switch (hair) {
    case 'Long':
    case 'HalfBun':
      return (
        <path
          d={`M${cx - 32} ${cy - 4} Q${cx - 38} ${cy + 34} ${cx - 30} ${cy + 62} L${cx + 30} ${cy + 62} Q${cx + 38} ${cy + 34} ${cx + 32} ${cy - 4} Z`}
          fill={fill}
        />
      );
    case 'Bob':
      return (
        <path
          d={`M${cx - 35} ${cy - 4} Q${cx - 40} ${cy + 28} ${cx - 28} ${cy + 38} L${cx + 28} ${cy + 38} Q${cx + 40} ${cy + 28} ${cx + 35} ${cy - 4} Z`}
          fill={fill}
        />
      );
    case 'Braids':
      return (
        <g fill={fill}>
          <rect x={cx - 34} y={cy + 6} width={10} height={54} rx={5} />
          <rect x={cx + 24} y={cy + 6} width={10} height={54} rx={5} />
        </g>
      );
    case 'Ponytail':
      return (
        <path
          d={`M${cx + 12} ${cy - 18} Q${cx + 42} ${cy - 4} ${cx + 34} ${cy + 46} Q${cx + 22} ${cy + 42} ${cx + 16} ${cy + 4} Z`}
          fill={fill}
        />
      );
    case 'Afro':
      return <circle cx={cx} cy={cy - 12} r={42} fill={fill} />;
    case 'Wolf':
      return (
        <path
          d={`M${cx - 34} ${cy - 2} L${cx - 38} ${cy + 44} L${cx - 22} ${cy + 36} L${cx + 22} ${cy + 36} L${cx + 38} ${cy + 44} L${cx + 34} ${cy - 2} Z`}
          fill={fill}
        />
      );
    default:
      return null;
  }
}

function HairFrontSvg({
  hair,
  base,
  tips,
  gradientId,
  hatKind,
  cx = 120,
  cy = 96,
}: {
  hair: string;
  base: string;
  tips: string;
  gradientId: string;
  hatKind: 'none' | 'beanie' | 'aodai' | 'straw' | 'cat' | 'astro';
  cx?: number;
  cy?: number;
}) {
  const fill = base === tips ? base : `url(#${gradientId})`;
  if (hatKind === 'cat' || hatKind === 'astro') {
    return (
      <path
        d={`M${cx - 26} ${cy - 16} Q${cx} ${cy - 28} ${cx + 26} ${cy - 16} Q${cx + 14} ${cy - 6} ${cx} ${cy - 12} Q${cx - 14} ${cy - 6} ${cx - 26} ${cy - 16} Z`}
        fill={base}
      />
    );
  }

  return (
    <g>
      {hair === 'Bun' || hair === 'HalfBun' ? (
        <circle cx={cx} cy={cy - 40} r={14} fill={base} />
      ) : null}
      {hair === 'Ponytail' ? (
        <circle cx={cx} cy={cy - 34} r={9} fill={base} />
      ) : null}
      {hair === 'Curly' ? (
        <g fill={fill}>
          <circle cx={cx - 18} cy={cy - 24} r={13} />
          <circle cx={cx} cy={cy - 29} r={15} />
          <circle cx={cx + 18} cy={cy - 24} r={13} />
          <circle cx={cx - 28} cy={cy - 10} r={10} />
          <circle cx={cx + 28} cy={cy - 10} r={10} />
        </g>
      ) : hair === 'TwoBlock' ? (
        <path
          d={`M${cx - 32} ${cy - 4} Q${cx - 30} ${cy - 36} ${cx} ${cy - 36} Q${cx + 30} ${cy - 36} ${cx + 32} ${cy - 4} Q${cx + 12} ${cy - 18} ${cx + 2} ${cy - 8} Q${cx - 12} ${cy - 18} ${cx - 32} ${cy - 4} Z`}
          fill={fill}
        />
      ) : hair === 'Crop' ? (
        <path
          d={`M${cx - 29} ${cy - 8} Q${cx - 26} ${cy - 34} ${cx} ${cy - 34} Q${cx + 26} ${cy - 34} ${cx + 29} ${cy - 8} Q${cx} ${cy - 18} ${cx - 29} ${cy - 8} Z`}
          fill={base}
        />
      ) : (
        <path
          d={`M${cx - 32} ${cy - 2} Q${cx - 32} ${cy - 36} ${cx} ${cy - 36} Q${cx + 32} ${cy - 36} ${cx + 32} ${cy - 2} Q${cx + 16} ${cy - 16} ${cx + 4} ${cy - 6} L${cx} ${cy - 15} L${cx - 8} ${cy - 6} Q${cx - 20} ${cy - 15} ${cx - 32} ${cy - 2} Z`}
          fill={fill}
        />
      )}
    </g>
  );
}

function FaceSvg({
  face,
  browColor,
  cx = 120,
  cy = 98,
}: {
  face: AvatarAppearance['face'];
  browColor: string;
  cx?: number;
  cy?: number;
}) {
  return (
    <g>
      <path
        d={`M${cx - 16} ${cy - 11} Q${cx - 11} ${cy - 14} ${cx - 6} ${cy - 11}`}
        stroke={browColor}
        strokeWidth={2.2}
        strokeLinecap="round"
        fill="none"
      />
      <path
        d={`M${cx + 6} ${cy - 11} Q${cx + 11} ${cy - 14} ${cx + 16} ${cy - 11}`}
        stroke={browColor}
        strokeWidth={2.2}
        strokeLinecap="round"
        fill="none"
      />
      {face === 'C' ? (
        <>
          <path
            d={`M${cx - 15} ${cy - 1} Q${cx - 11} ${cy + 2} ${cx - 7} ${cy - 1}`}
            stroke={INK_DARK}
            strokeWidth={2.4}
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M${cx + 7} ${cy - 1} Q${cx + 11} ${cy + 2} ${cx + 15} ${cy - 1}`}
            stroke={INK_DARK}
            strokeWidth={2.4}
            strokeLinecap="round"
            fill="none"
          />
        </>
      ) : (
        <>
          <ellipse cx={cx - 11} cy={cy - 1} rx={3.8} ry={4.6} fill={INK_DARK} />
          <ellipse cx={cx + 11} cy={cy - 1} rx={3.8} ry={4.6} fill={INK_DARK} />
          <circle cx={cx - 12.2} cy={cy - 2.6} r={1.3} fill={CREAM_PAGE} />
          <circle cx={cx + 9.8} cy={cy - 2.6} r={1.3} fill={CREAM_PAGE} />
        </>
      )}
      {face === 'B' ? (
        <g fill={toCssHex('C66B4F')} fillOpacity={0.7}>
          <circle cx={cx - 16} cy={cy + 6} r={1.2} />
          <circle cx={cx - 12} cy={cy + 7} r={1.1} />
          <circle cx={cx + 12} cy={cy + 7} r={1.1} />
          <circle cx={cx + 16} cy={cy + 6} r={1.2} />
        </g>
      ) : null}
      <path
        d={`M${cx - 5} ${cy + 11} Q${cx} ${face === 'C' ? cy + 13 : cy + 15} ${cx + 5} ${cy + 11}`}
        stroke={INK_DARK}
        strokeWidth={2}
        strokeLinecap="round"
        fill="none"
      />
    </g>
  );
}

/** Static 2D SVG avatar preview reflecting pose, skin, body, hair, set/clothes, and worn accessories. */
export function AvatarStaticPreview({
  appearance,
  pose,
  className,
}: {
  appearance: AvatarAppearance;
  pose: AvatarPose;
  className?: string;
}) {
  const gradId = useId();
  const worn = wornAccessories(appearance);
  const skin = skinColor(appearance.skin);
  const { base: hairBase, tips: hairTip } = hairColors(appearance);
  const browHex = toCssHex(
    WARDROBE.hairColor[appearance.hairColor ?? 'hair_black']?.[1] ?? '3B2A24',
  );
  const palette = outfitPalette(appearance);
  const body = appearance.body ?? 'Regular';
  const torsoScale = body === 'Slim' ? 0.88 : body === 'Broad' ? 1.16 : 1;
  const isSit = pose === 'sit';
  const isWalk = pose === 'walk';

  const hatKind: 'none' | 'beanie' | 'aodai' | 'straw' | 'cat' | 'astro' =
    appearance.set === 'Astronaut'
      ? 'astro'
      : appearance.set === 'Cat'
        ? 'cat'
        : appearance.set === 'AoDai'
          ? 'aodai'
          : appearance.set === 'Gardener'
            ? 'straw'
            : worn.includes('Beanie')
              ? 'beanie'
              : 'none';

  const outfitLabel = appearance.set
    ? WARDROBE.sets[appearance.set]?.name ?? appearance.set
    : `${appearance.top} and ${appearance.bottom}`;
  const hairLabel = WARDROBE.hair[appearance.hair] ?? appearance.hair;
  const poseLabel = pose === 'sit' ? 'Sitting' : pose === 'walk' ? 'Walking' : 'Standing';
  const accSummary = worn.length > 0 ? `, wearing ${worn.join(', ')}` : '';
  const ariaLabel = `Avatar preview: ${poseLabel}, ${body} body, Tone ${appearance.skin}, ${hairLabel} hair, ${outfitLabel}${accSummary}`;

  const bodyShiftY = isSit ? 18 : 0;
  const headY = 96 + bodyShiftY;

  return (
    <svg
      data-testid="avatar-static-preview"
      role="img"
      aria-label={ariaLabel}
      viewBox="0 0 240 290"
      className={className ?? 'h-full w-full select-none'}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="55%" stopColor={hairBase} />
          <stop offset="100%" stopColor={hairTip} />
        </linearGradient>
      </defs>

      <rect width="240" height="290" fill={STAGE_BG} />
      <ellipse cx="120" cy="252" rx="108" ry="26" fill={FLOOR_OAK} />
      <ellipse cx="120" cy="250" rx="76" ry="18" fill={RUG_GREEN} />
      <ellipse cx="120" cy="249" rx="34" ry="8" fill={SHADOW_DARK} fillOpacity={0.35} />

      {/* Library chair when seated */}
      {isSit ? (
        <g>
          <rect x="86" y="138" width="68" height="44" rx="8" fill={CHAIR_CUSHION} />
          <rect x="82" y="134" width="8" height="106" rx="3" fill={CHAIR_WOOD} />
          <rect x="150" y="134" width="8" height="106" rx="3" fill={CHAIR_WOOD} />
          <rect x="82" y="196" width="76" height="12" rx="4" fill={CHAIR_CUSHION} />
          <rect x="80" y="206" width="80" height="8" rx="3" fill={CHAIR_WOOD} />
        </g>
      ) : null}

      {/* Backpack behind shoulders when worn and not seated */}
      {!isSit && worn.includes('Backpack') ? (
        <rect
          x={120 - 32 * torsoScale}
          y={132 + bodyShiftY}
          width={64 * torsoScale}
          height={56}
          rx={12}
          fill={toCssHex(
            appearance.packColor === 'forest' ? '2C5240' : '6D4C3D',
          )}
        />
      ) : null}

      {/* Hair behind head */}
      <HairBackSvg
        hair={appearance.hair}
        base={hairBase}
        tips={hairTip}
        gradientId={gradId}
        cy={headY}
      />

      {/* Legs & Shoes */}
      {isSit ? (
        <g>
          <rect x="94" y="194" width="22" height="38" rx="8" fill={palette.bottom} />
          <rect x="124" y="194" width="22" height="38" rx="8" fill={palette.bottom} />
          <ellipse cx="105" cy="235" rx="12" ry="7" fill={palette.shoes} />
          <ellipse cx="135" cy="235" rx="12" ry="7" fill={palette.shoes} />
        </g>
      ) : (
        <g>
          <g transform={isWalk ? 'rotate(11 108 194)' : undefined}>
            <rect
              x={appearance.bottom === 'Wide' ? 92 : 95}
              y="194"
              width={appearance.bottom === 'Wide' ? 24 : 20}
              height="48"
              rx="8"
              fill={palette.bottom}
            />
            <ellipse cx="105" cy="246" rx="13" ry="7" fill={palette.shoes} />
          </g>
          <g transform={isWalk ? 'rotate(-11 132 194)' : undefined}>
            <rect
              x={appearance.bottom === 'Wide' ? 124 : 125}
              y="194"
              width={appearance.bottom === 'Wide' ? 24 : 20}
              height="48"
              rx="8"
              fill={palette.bottom}
            />
            <ellipse cx="135" cy="246" rx="13" ry="7" fill={palette.shoes} />
          </g>
        </g>
      )}

      {/* Torso */}
      <g transform={`translate(120 0) scale(${torsoScale} 1) translate(-120 0)`}>
        {appearance.set === 'AoDai' ? (
          <path
            d={`M90 ${134 + bodyShiftY} L150 ${134 + bodyShiftY} L154 ${226 + bodyShiftY * 0.4} L86 ${226 + bodyShiftY * 0.4} Z`}
            fill={palette.primary}
          />
        ) : appearance.set === 'Academy' && (appearance.cut ?? 0) === 1 ? (
          <g>
            <rect x="88" y={134 + bodyShiftY} width="64" height="58" rx="14" fill={palette.primary} />
            <path d={`M90 ${186 + bodyShiftY} L150 ${186 + bodyShiftY} L158 ${212 + bodyShiftY} L82 ${212 + bodyShiftY} Z`} fill={palette.bottom} />
            <polygon points={`120,${136 + bodyShiftY} 111,${152 + bodyShiftY} 129,${152 + bodyShiftY}`} fill={palette.secondary} />
            <circle cx="120" cy={149 + bodyShiftY} r="4" fill={toCssHex('A8452C')} />
          </g>
        ) : (
          <rect
            x="88"
            y={134 + bodyShiftY}
            width="64"
            height={appearance.set === 'Scholar' || appearance.set === 'Raincoat' ? 84 : 68}
            rx="16"
            fill={palette.primary}
          />
        )}

        {/* Torso details per skin/top */}
        {appearance.set === 'Cat' ? (
          <ellipse cx="120" cy={168 + bodyShiftY} rx="18" ry="22" fill={palette.secondary} />
        ) : null}
        {appearance.set === 'Astronaut' ? (
          <rect x="104" y={150 + bodyShiftY} width="32" height="16" rx="4" fill={palette.secondary} />
        ) : null}
        {appearance.set === 'Winter' ? (
          <rect x="96" y={132 + bodyShiftY} width="48" height="14" rx="7" fill={palette.secondary} />
        ) : null}
        {!appearance.set && appearance.top === 'Cardigan' ? (
          <rect x="115" y={136 + bodyShiftY} width="10" height="62" rx="4" fill={palette.secondary} />
        ) : null}
        {!appearance.set && appearance.top === 'Vest' ? (
          <polygon points={`108,${134 + bodyShiftY} 132,${134 + bodyShiftY} 120,${154 + bodyShiftY}`} fill={CREAM_PAGE} />
        ) : null}

        {/* Backpack straps */}
        {!isSit && worn.includes('Backpack') ? (
          <g fill={toCssHex('4A6B4E')}>
            <rect x="96" y={134 + bodyShiftY} width="6" height="44" rx="3" />
            <rect x="138" y={134 + bodyShiftY} width="6" height="44" rx="3" />
          </g>
        ) : null}
      </g>

      {/* Arms & Hands */}
      {(() => {
        const leftArmX = 120 - 32 * torsoScale - 14;
        const leftHandCx = 120 - 32 * torsoScale - 6;
        const rightArmX = 120 + 32 * torsoScale - 2;
        const rightHandCx = 120 + 32 * torsoScale + 6;
        const pivotY = 144 + bodyShiftY;
        const handFill =
          appearance.set === 'Astronaut'
            ? toCssHex('58545D')
            : appearance.set === 'Gardener'
              ? toCssHex('C68642')
              : skin;
        const leftTransform = isWalk
          ? `rotate(-16 ${leftHandCx} ${pivotY})`
          : isSit
            ? `rotate(-32 ${leftHandCx} ${pivotY})`
            : undefined;
        const rightTransform = isWalk
          ? `rotate(16 ${rightHandCx} ${pivotY})`
          : isSit
            ? `rotate(32 ${rightHandCx} ${pivotY})`
            : undefined;

        return (
          <g>
            <g transform={leftTransform}>
              <rect
                x={leftArmX}
                y={136 + bodyShiftY}
                width="16"
                height="48"
                rx="8"
                fill={palette.primary}
              />
              <circle cx={leftHandCx} cy={186 + bodyShiftY} r="7" fill={handFill} />
            </g>
            <g transform={rightTransform}>
              <rect
                x={rightArmX}
                y={136 + bodyShiftY}
                width="16"
                height="48"
                rx="8"
                fill={palette.primary}
              />
              <circle cx={rightHandCx} cy={186 + bodyShiftY} r="7" fill={handFill} />
            </g>
          </g>
        );
      })()}

      {/* Open book when seated */}
      {isSit ? (
        <g>
          <polygon points="94,174 120,178 120,194 94,190" fill={CREAM_PAGE} />
          <polygon points="146,174 120,178 120,194 146,190" fill={toCssHex('E4DAC4')} />
        </g>
      ) : null}

      {/* Hood / Helmet behind face */}
      {hatKind === 'cat' ? (
        <g fill={palette.primary}>
          <polygon points={`88,${headY - 22} 96,${headY - 52} 112,${headY - 30}`} />
          <polygon points={`152,${headY - 22} 144,${headY - 52} 128,${headY - 30}`} />
          <circle cx="120" cy={headY} r="36" />
        </g>
      ) : null}
      {hatKind === 'astro' ? (
        <circle cx="120" cy={headY - 2} r="40" fill={palette.primary} />
      ) : null}

      {/* Head & Face */}
      <circle cx="120" cy={headY} r="30" fill={skin} />
      <FaceSvg face={appearance.face} browColor={browHex} cy={headY + 2} />

      {/* Front hair */}
      <HairFrontSvg
        hair={appearance.hair}
        base={hairBase}
        tips={hairTip}
        gradientId={gradId}
        hatKind={hatKind}
        cy={headY}
      />

      {/* Glasses */}
      {worn.includes('Glasses') ? (
        <g stroke={toCssHex('3B2A24')} strokeWidth="2.2" fill="none">
          <circle cx="109" cy={headY + 1} r="7.5" />
          <circle cx="131" cy={headY + 1} r="7.5" />
          <line x1="116.5" y1={headY + 1} x2="123.5" y2={headY + 1} />
        </g>
      ) : null}

      {/* Hats & Headphones */}
      {hatKind === 'beanie' ? (
        <g>
          <path
            d={`M88 ${headY - 12} Q88 ${headY - 46} 120 ${headY - 46} Q152 ${headY - 46} 152 ${headY - 12} Z`}
            fill={toCssHex('D4692D')}
          />
          <rect x="85" y={headY - 18} width="70" height="12" rx="6" fill={toCssHex('B3511E')} />
        </g>
      ) : null}
      {hatKind === 'aodai' ? (
        <g>
          <rect x="86" y={headY - 28} width="68" height="16" rx="8" fill={palette.primary} />
          <line x1="88" y1={headY - 20} x2="152" y2={headY - 20} stroke={palette.secondary} strokeWidth="2" />
        </g>
      ) : null}
      {hatKind === 'straw' ? (
        <g>
          <ellipse cx="120" cy={headY - 22} rx="48" ry="10" fill={toCssHex('DEC07D')} />
          <path
            d={`M94 ${headY - 22} Q96 ${headY - 44} 120 ${headY - 44} Q144 ${headY - 44} 146 ${headY - 22} Z`}
            fill={toCssHex('D3B26B')}
          />
          <rect x="94" y={headY - 27} width="52" height="5" fill={toCssHex('A8452C')} />
        </g>
      ) : null}
      {worn.includes('Headphones') ? (
        <g>
          <path
            d={`M86 ${headY - 2} Q86 ${headY - 42} 120 ${headY - 42} Q154 ${headY - 42} 154 ${headY - 2}`}
            stroke={CREAM_PAGE}
            strokeWidth="5"
            fill="none"
          />
          <rect x="80" y={headY - 10} width="12" height="22" rx="6" fill={CREAM_PAGE} />
          <rect x="148" y={headY - 10} width="12" height="22" rx="6" fill={CREAM_PAGE} />
        </g>
      ) : null}
    </svg>
  );
}

/** Compact sage-backdrop thumbnail for the 9 skin cards without eager GLB fetches. */
export function SkinThumbnail({
  setKey,
  appearance,
}: {
  setKey?: string;
  appearance: AvatarAppearance;
}) {
  const thumbAppearance: AvatarAppearance = {
    ...appearance,
    set: setKey,
    way: appearance.set === setKey ? appearance.way ?? 0 : 0,
    cut: appearance.set === setKey ? appearance.cut ?? 0 : 0,
  };
  const palette = outfitPalette(thumbAppearance);
  const skin = skinColor(appearance.skin);
  const hair = toCssHex(
    WARDROBE.hairColor[appearance.hairColor ?? 'hair_black']?.[1] ?? '3B2A24',
  );

  return (
    <svg
      viewBox="0 0 96 108"
      className="h-24 w-full"
      style={{ backgroundColor: STAGE_BG }}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <rect width="96" height="108" fill={STAGE_BG} />
      <ellipse cx="48" cy="96" rx="22" ry="5" fill={SHADOW_DARK} fillOpacity={0.3} />
      {setKey === 'Cat' ? (
        <g fill={palette.primary}>
          <polygon points="33,30 37,15 44,24" />
          <polygon points="63,30 59,15 52,24" />
          <circle cx="48" cy="34" r="17" />
        </g>
      ) : null}
      {setKey === 'Astronaut' ? <circle cx="48" cy="34" r="19" fill={palette.primary} /> : null}
      <rect x="38" y="72" width="8" height="22" rx="4" fill={palette.bottom} />
      <rect x="50" y="72" width="8" height="22" rx="4" fill={palette.bottom} />
      <rect
        x="34"
        y="48"
        width="28"
        height={setKey === 'AoDai' || setKey === 'Scholar' || setKey === 'Raincoat' ? 38 : 28}
        rx="8"
        fill={palette.primary}
      />
      <rect x="26" y="50" width="7" height="22" rx="3" fill={palette.primary} />
      <rect x="63" y="50" width="7" height="22" rx="3" fill={palette.primary} />
      <circle cx="48" cy="34" r="13" fill={skin} />
      <path d="M35 32 Q35 19 48 19 Q61 19 61 32 Q53 26 48 29 Q42 26 35 32 Z" fill={hair} />
      {setKey === 'AoDai' ? (
        <rect x="33" y="21" width="30" height="7" rx="3" fill={palette.primary} />
      ) : null}
      {setKey === 'Gardener' ? (
        <ellipse cx="48" cy="23" rx="22" ry="5" fill={toCssHex('DEC07D')} />
      ) : null}
      <circle cx="43" cy="35" r="1.8" fill={INK_DARK} />
      <circle cx="53" cy="35" r="1.8" fill={INK_DARK} />
      {setKey === 'Academy' ? (
        <polygon points="48,50 44,58 52,58" fill={palette.secondary} />
      ) : null}
      {setKey === 'Winter' ? (
        <rect x="37" y="47" width="22" height="6" rx="3" fill={palette.secondary} />
      ) : null}
    </svg>
  );
}

/** Compact sage-backdrop thumbnail for the 12 hairstyle cards without eager GLB fetches. */
export function HairThumbnail({
  hairKey,
  appearance,
}: {
  hairKey: string;
  appearance: AvatarAppearance;
}) {
  const gradId = useId();
  const { base, tips } = hairColors(appearance);
  const skin = skinColor(appearance.skin);
  const brow = toCssHex(
    WARDROBE.hairColor[appearance.hairColor ?? 'hair_black']?.[1] ?? '3B2A24',
  );

  return (
    <svg
      viewBox="0 0 96 96"
      className="h-24 w-full"
      style={{ backgroundColor: STAGE_BG }}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="55%" stopColor={base} />
          <stop offset="100%" stopColor={tips} />
        </linearGradient>
      </defs>
      <rect width="96" height="96" fill={STAGE_BG} />
      <g transform="translate(48 56) scale(0.75) translate(-120 -96)">
        <HairBackSvg hair={hairKey} base={base} tips={tips} gradientId={gradId} />
        <rect x="96" y="124" width="48" height="36" rx="12" fill={SKIN_DEFAULT} fillOpacity={0.25} />
        <circle cx="120" cy="96" r="30" fill={skin} />
        <FaceSvg face={appearance.face} browColor={brow} />
        <HairFrontSvg
          hair={hairKey}
          base={base}
          tips={tips}
          gradientId={gradId}
          hatKind="none"
        />
      </g>
    </svg>
  );
}
