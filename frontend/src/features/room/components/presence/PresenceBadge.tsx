import React from 'react';
import { CheckCircle2, Clock, Coffee, HelpCircle, Target } from 'lucide-react';
import { Badge } from '../../../../components/ui/badge';
import { AVAILABILITY_CONFIG } from '../../constants';
import type { StudyAvailability } from '../../types';

interface AvailabilityIconProps {
  availability: StudyAvailability;
  className?: string;
}

export const AvailabilityIcon: React.FC<AvailabilityIconProps> = ({
  availability,
  className = 'shrink-0',
}) => {
  switch (availability) {
    case 'focusing':
      return <Target size={16} className={className} aria-hidden="true" />;
    case 'available':
      return <CheckCircle2 size={16} className={className} aria-hidden="true" />;
    case 'need_help':
      return <HelpCircle size={16} className={className} aria-hidden="true" />;
    case 'break':
      return <Coffee size={16} className={className} aria-hidden="true" />;
    case 'away':
      return <Clock size={16} className={className} aria-hidden="true" />;
  }
};

interface PresenceBadgeProps {
  availability: StudyAvailability;
  className?: string;
}

export const PresenceBadge: React.FC<PresenceBadgeProps> = ({ availability, className }) => {
  const cfg = AVAILABILITY_CONFIG[availability];
  return (
    <Badge variant={cfg.variant} className={className}>
      <AvailabilityIcon availability={availability} />
      <span>{cfg.label}</span>
    </Badge>
  );
};
