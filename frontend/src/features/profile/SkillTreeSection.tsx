import React from 'react';
import { motion } from 'motion/react';
import { BrainCircuit } from 'lucide-react';
import type { SkillNode } from '@nexus/contracts';
import { CATEGORY_COLORS } from './constants';

interface SkillTreeSectionProps {
  skills: SkillNode[];
}

const SkillTreeSection: React.FC<SkillTreeSectionProps> = ({ skills }) => (
  <section className="glass rounded-3xl p-6 md:p-8">
    <h3 className="text-xl md:text-2xl font-display font-bold mb-6 flex items-center gap-3">
      <BrainCircuit className="text-blue-400" size={22} /> Skill Tree
    </h3>
    {skills.length === 0 ? (
      <p className="text-fg-muted text-sm">Join study rooms to build your skill tree.</p>
    ) : (
      <div className="space-y-4">
        {skills.map((skill, i) => {
          const pct = Math.min(100, Math.round(skill.proficiencyScore));
          const catColor = CATEGORY_COLORS[skill.category] || CATEGORY_COLORS.default;
          return (
            <div key={i}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-sm">{skill.name}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${catColor}`}>
                    {skill.category}
                  </span>
                  {skill.sessionsJoined > 0 && (
                    <span className="text-[10px] text-fg-subtle">{skill.sessionsJoined} sessions</span>
                  )}
                </div>
                <span className="text-xs font-bold text-fg-muted">{pct}%</span>
              </div>
              <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 1, delay: i * 0.1 }}
                  className="h-full rounded-full bg-gradient-to-r from-blue-600 to-purple-500"
                />
              </div>
            </div>
          );
        })}
      </div>
    )}
  </section>
);

export default SkillTreeSection;
