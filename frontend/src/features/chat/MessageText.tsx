import React from 'react';
import type { Mention } from '@nexus/contracts';
import { parts } from './mentions';

export interface MessageTextProps {
  body: string;
  mentions?: readonly Mention[];
  currentUserId?: string | null;
  className?: string;
}

export const MessageText: React.FC<MessageTextProps> = ({
  body,
  mentions = [],
  currentUserId,
  className,
}) => {
  const segments = parts(body, mentions);
  const mentionsMe = Boolean(currentUserId && mentions.some((m) => m.userId === currentUserId));

  return (
    <span className={className}>
      {mentionsMe && (
        <span className="block text-xs font-bold text-primary mb-1">Mentions you</span>
      )}
      {segments.map((segment, index) =>
        segment.type === 'mention' ? (
          <span key={index} className="font-bold text-primary">
            {segment.text}
          </span>
        ) : (
          <React.Fragment key={index}>{segment.text}</React.Fragment>
        ),
      )}
    </span>
  );
};
