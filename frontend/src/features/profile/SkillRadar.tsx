import React from 'react';
import { Target } from 'lucide-react';
import type { RadarLabelPoint } from './constants';

interface SkillRadarProps {
  radarPoints: string;
  labelPoints: RadarLabelPoint[];
}

const SkillRadar: React.FC<SkillRadarProps> = ({ radarPoints, labelPoints }) => (
  <div className="glass rounded-3xl p-6 md:p-8">
    <h3 className="text-base md:text-lg font-bold mb-6 flex items-center gap-2">
      <Target size={18} className="text-blue-400" /> Skill Archetype
    </h3>
    <div className="relative w-44 h-44 md:w-52 md:h-52 mx-auto">
      <svg viewBox="0 0 100 100" className="w-full h-full" role="img" aria-label="Skill archetype radar chart">
        {[38, 28, 18, 8].map((r) => (
          <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="0.5" />
        ))}
        <polygon
          points={radarPoints}
          fill="rgba(96,165,250,0.25)"
          stroke="rgba(96,165,250,0.7)"
          strokeWidth="1.5"
        />
        {labelPoints.map((lp, i) => (
          <text
            key={i}
            x={lp.x}
            y={lp.y}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="5"
            fill="rgba(255,255,255,0.75)"
            fontWeight="bold"
          >
            {lp.label}
          </text>
        ))}
      </svg>
    </div>
  </div>
);

export default SkillRadar;
