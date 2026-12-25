import React, { useId } from 'react';
import { AlertCircle, LoaderCircle } from 'lucide-react';
import type { GroupPreviewResponse } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { adminViewText, groupMembersSeeText } from '../../lib/privacyTexts';
import { GroupLogo } from './GroupLogo';
import { GROUP_SIZE } from './rules';

interface JoinGroupProps {
  /** Neither `preview` nor `refusal`: still loading. */
  preview?: GroupPreviewResponse;
  refusal?: string;
  isJoining: boolean;
  error: string;
  onJoin: () => void;
  onBack: () => void;
}

const Frame: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Card className="mx-auto max-w-[560px] space-y-6">{children}</Card>
);

const Back: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <Button type="button" variant="ghost" onClick={onBack}>
    Back to groups
  </Button>
);

export const JoinGroup: React.FC<JoinGroupProps> = ({
  preview,
  refusal,
  isJoining,
  error,
  onJoin,
  onBack,
}) => {
  const fullId = useId();
  const fullText = `This group is full (${GROUP_SIZE} people).`;

  if (refusal) {
    return (
      <Frame>
        <h2 className="text-2xl font-display font-bold text-fg">Study group</h2>
        <p className="text-sm text-fg-muted max-w-prose">{refusal}</p>
        <Back onBack={onBack} />
      </Frame>
    );
  }

  if (!preview) {
    return (
      <Frame>
        <div role="status" className="flex min-h-[360px] items-center justify-center gap-3">
          <LoaderCircle className="animate-spin text-primary" size={18} aria-hidden="true" />
          <span className="text-sm text-fg-muted">Loading group...</span>
        </div>
      </Frame>
    );
  }

  const { group, isFull } = preview;
  return (
    <Frame>
      <div className="space-y-4">
        <p className="text-sm text-fg-muted">Study group</p>
        <div className="flex items-center gap-3">
          <GroupLogo icon={group.icon} color={group.color} size="lg" />
          <h2 className="min-w-0 break-words text-2xl md:text-3xl font-display font-bold text-fg">
            {group.name}
          </h2>
        </div>
        <p className="text-sm text-fg-muted">
          Owner: {group.ownerName} · {group.memberCount} of {GROUP_SIZE} members
        </p>
      </div>
      <div className="space-y-2 text-sm text-fg-muted max-w-prose">
        <p>{groupMembersSeeText}</p>
        <p>{adminViewText("the group's room")}</p>
      </div>
      {isFull && (
        <p id={fullId} className="text-sm text-fg">
          {fullText}
        </p>
      )}
      {error && !(isFull && error === fullText) && (
        <p role="alert" className="flex items-start gap-2 text-sm text-danger">
          <AlertCircle size={16} className="mt-1 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          type="button"
          disabled={isFull || isJoining}
          aria-describedby={isFull ? fullId : undefined}
          onClick={onJoin}
        >
          {isJoining ? 'Joining...' : 'Join group'}
        </Button>
        <Back onBack={onBack} />
      </div>
    </Frame>
  );
};
