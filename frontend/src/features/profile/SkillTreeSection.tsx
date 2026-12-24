import React from 'react';
import { BrainCircuit } from 'lucide-react';
import type { SkillNode } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { getCategoryBadgeVariant } from './constants';

interface SkillTreeSectionProps {
  skills: SkillNode[];
}

const SkillTreeSection: React.FC<SkillTreeSectionProps> = ({ skills }) => (
  <section>
    <Card className="space-y-4">
      <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
        <BrainCircuit className="text-accent shrink-0" size={20} />
        Skill Tree
      </h3>
      {skills.length === 0 ? (
        <p className="text-sm text-fg-muted">Join study rooms to build your skill tree.</p>
      ) : (
        <div className="space-y-4">
          {skills.map((skill, i) => {
            const pct = Math.min(100, Math.round(skill.proficiencyScore));
            return (
              <div key={skill.slug || i} className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                    <span className="text-base font-bold text-fg break-words min-w-0">
                      {skill.name}
                    </span>
                    <Badge variant={getCategoryBadgeVariant(skill.category)}>
                      {skill.category}
                    </Badge>
                    {skill.sessionsJoined > 0 && (
                      <span className="text-xs text-fg-subtle">{skill.sessionsJoined} sessions</span>
                    )}
                  </div>
                  <span className="text-sm font-bold tabular-nums text-fg shrink-0">{pct}%</span>
                </div>
                <div className="w-full h-2 bg-surface-3 rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  </section>
);

export default SkillTreeSection;
