import * as React from 'react';
import type { HallTableItem } from '../../../src/features/hall-overlay';

interface HallBackdropProps {
  tables: readonly HallTableItem[];
  selectedRoomId: string | null;
  cameraYawDeg: number;
  reducedMotion: boolean;
  onSelect: (roomId: string) => void;
}

export const HallBackdrop: React.FC<HallBackdropProps> = ({
  tables,
  selectedRoomId,
  cameraYawDeg,
  reducedMotion,
  onSelect,
}) => {
  return (
    <div className="relative h-full w-full overflow-hidden bg-surface select-none">
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        style={{
          transform: `translateX(${Math.max(-8, Math.min(8, cameraYawDeg * 0.25))}%)`,
          transition: reducedMotion ? 'none' : undefined,
        }}
        className="h-full w-full transition-transform duration-200"
      >
        <defs>
          <linearGradient id="hallSunWall" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#D7B889" />
            <stop offset="55%" stopColor="#B88E58" />
            <stop offset="100%" stopColor="#7C5A34" />
          </linearGradient>
          <linearGradient id="hallFloor" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#C99660" />
            <stop offset="100%" stopColor="#9A693C" />
          </linearGradient>
          <linearGradient id="hallSunbeam" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F8E7B9" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#F8E7B9" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Warm Reading Hall walls & vaulted ceiling */}
        <rect width="1440" height="900" fill="url(#hallSunWall)" />
        <path d="M0,0 L1440,0 L1180,220 L260,220 Z" fill="#8A653E" />

        {/* Sunlit tall arched windows on left */}
        {[
          { x: 40, y: 120, w: 120, h: 420 },
          { x: 200, y: 170, w: 96, h: 330 },
          { x: 330, y: 210, w: 74, h: 250 },
        ].map((win, idx) => (
          <g key={idx}>
            <rect
              x={win.x}
              y={win.y}
              width={win.w}
              height={win.h}
              rx={win.w / 2}
              fill="#EFE7C8"
              stroke="#684928"
              strokeWidth="10"
            />
            <line
              x1={win.x + win.w / 2}
              y1={win.y}
              x2={win.x + win.w / 2}
              y2={win.y + win.h}
              stroke="#684928"
              strokeWidth="5"
            />
          </g>
        ))}

        {/* Timber gallery balcony & bookshelves on right */}
        <rect x="980" y="180" width="460" height="420" fill="#6F4C2B" />
        <rect x="980" y="160" width="460" height="24" fill="#8F673E" />
        {[1010, 1110, 1210, 1310].map((bx) => (
          <g key={bx}>
            <rect x={bx} y="240" width="84" height="300" fill="#52361D" />
            <rect x={bx + 6} y="260" width="72" height="14" fill="#9D754A" />
            <rect x={bx + 6} y="310" width="72" height="14" fill="#708962" />
            <rect x={bx + 6} y="360" width="72" height="14" fill="#B58A58" />
          </g>
        ))}

        {/* Distant archway */}
        <path
          d="M520,500 L520,250 A200,150 0 0,1 920,250 L920,500 Z"
          fill="#5B3F24"
          stroke="#9A7044"
          strokeWidth="16"
        />
        <rect x="590" y="250" width="260" height="240" fill="#462F1B" />

        {/* Warm wood floor */}
        <polygon points="0,900 440,500 1000,500 1440,900" fill="url(#hallFloor)" />

        {/* Central green botanical carpet aisle */}
        <polygon points="480,900 660,500 780,500 960,900" fill="#3D5C43" />
        <polygon
          points="498,900 666,506 774,506 942,900"
          fill="none"
          stroke="#C8B27A"
          strokeWidth="3"
        />

        {/* Sunbeams across floor */}
        <polygon points="100,520 500,520 820,860 120,860" fill="url(#hallSunbeam)" />

        {/* Reading tables (left & right wings) */}
        {[
          { x: 110, y: 540, w: 300, h: 120 },
          { x: 250, y: 440, w: 220, h: 80 },
          { x: 1010, y: 540, w: 310, h: 120 },
          { x: 960, y: 440, w: 220, h: 80 },
        ].map((t, i) => (
          <g key={i}>
            <rect x={t.x} y={t.y} width={t.w} height={t.h} rx="10" fill="#8C6239" stroke="#5A3C1E" strokeWidth="4" />
            {/* Emerald reading lamps */}
            <ellipse cx={t.x + t.w * 0.35} cy={t.y + 18} rx="22" ry="11" fill="#2A6B52" />
            <ellipse cx={t.x + t.w * 0.7} cy={t.y + 20} rx="20" ry="10" fill="#2A6B52" />
            {/* Stylized seated silhouettes */}
            <circle cx={t.x + t.w * 0.28} cy={t.y - 24} r="22" fill="#463325" />
            <circle cx={t.x + t.w * 0.68} cy={t.y - 20} r="20" fill="#3B2B20" />
          </g>
        ))}

        {/* Hanging Languages sign */}
        <g>
          <rect x="290" y="210" width="130" height="44" rx="8" fill="#3D5236" stroke="#C5A96A" strokeWidth="3" />
          <text
            x="355"
            y="238"
            textAnchor="middle"
            fill="#F5ECCF"
            fontSize="18"
            fontWeight="bold"
            fontFamily="sans-serif"
          >
            Languages
          </text>
        </g>

        {/* Explorer avatar silhouette in center aisle */}
        <g>
          <ellipse cx="720" cy="790" rx="44" ry="14" fill="#2B3D2E" opacity="0.55" />
          <rect x="692" y="680" width="56" height="84" rx="18" fill="#9E3C33" />
          <rect x="702" y="692" width="36" height="44" rx="10" fill="#5D7D4E" />
          <circle cx="720" cy="642" r="32" fill="#3C291E" />
          <rect x="684" y="630" width="12" height="24" rx="6" fill="#E8DEC0" />
          <rect x="744" y="630" width="12" height="24" rx="6" fill="#E8DEC0" />
        </g>
      </svg>

      {/* Transparent hit-target buttons over the drawn desks */}
      {[
        { leftPct: 18, topPct: 66, widthPct: 21, heightPct: 14 },
        { leftPct: 25, topPct: 53, widthPct: 16, heightPct: 10 },
        { leftPct: 81, topPct: 66, widthPct: 22, heightPct: 14 },
        { leftPct: 74, topPct: 53, widthPct: 16, heightPct: 10 },
      ].map((slot, index) => {
        const table = tables[index];
        if (!table) return null;
        const selected = table.roomId === selectedRoomId;
        return (
          <button
            key={table.roomId}
            type="button"
            aria-label={`Select ${table.title}`}
            aria-pressed={selected}
            onClick={() => onSelect(table.roomId)}
            style={{
              left: `${slot.leftPct}%`,
              top: `${slot.topPct}%`,
              width: `${slot.widthPct}%`,
              height: `${slot.heightPct}%`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 min-h-11 rounded-2xl border-2 border-transparent bg-transparent hover:border-primary/40 focus-visible:border-primary"
          />
        );
      })}
    </div>
  );
};
