import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, Users, Video, VideoOff } from 'lucide-react';
import type { AuthUser, Goal, GoalInput, ParticipantStatus } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { StudyPlanEntry } from '../../study-plan';
import { goalRows } from '../state/goals';
import type { MemberAction, Role } from '../state/moderation';
import { resolveStudyPresence, toLegacyStatus } from '../state/presence';
import type { CommandResult } from '../state/RoomProvider';
import type { MobileTab, RoomParticipant, StudyPresence } from '../types';
import { GoalForm } from './goals/GoalForm';
import { GoalList } from './goals/GoalList';
import { PeopleCollapseButton } from './focus/PeopleToggle';
import { MemberMenu } from './moderation/MemberMenu';
import { PresenceBadge } from './presence/PresenceBadge';
import { StudyPresenceControls } from './presence/StudyPresenceControls';

interface ParticipantsSidebarProps {
  roomId?: string;
  currentUser: AuthUser;
  participants: RoomParticipant[];
  visibleCount: number;
  isLurking: boolean;
  isHost: boolean;
  myRole: Role;
  myStatus: ParticipantStatus;
  myPresence?: StudyPresence;
  isUpdatingPresence?: boolean;
  presenceError?: string;
  onClearPresenceError?: () => void;
  busyMemberKey?: string | null;
  listRef?: React.RefObject<HTMLDivElement | null>;
  onMemberAction?: (
    action: MemberAction,
    target: { userId: string; name: string; role: Role },
    triggerEl: HTMLButtonElement | null,
  ) => void;
  onSetStatus: (status: ParticipantStatus) => void;
  onUpdatePresence?: (next: StudyPresence) => Promise<CommandResult>;
  isMicOn: boolean;
  isCameraOn: boolean;
  activeTab: MobileTab;
  goalsByUserId: Record<string, Goal[]>;
  seenNames: Record<string, string>;
  stripDismissed: boolean;
  isGoalFormOpen: boolean;
  goalFormFocusKey: number;
  onOpenGoalForm: () => void;
  onCloseGoalForm: () => void;
  onSetGoals: (goals: GoalInput[]) => Promise<CommandResult>;
  onToggleGoal: (goalId: string, done: boolean) => Promise<void>;
  panelId?: string;
  isFolded?: boolean;
  onCollapse?: () => void;
  collapseButtonRef?: React.Ref<HTMLButtonElement>;
}

export const ParticipantsSidebar: React.FC<ParticipantsSidebarProps> = ({
  roomId,
  currentUser,
  participants,
  visibleCount,
  isLurking,
  isHost,
  myRole,
  myStatus,
  myPresence,
  isUpdatingPresence,
  presenceError,
  onClearPresenceError,
  busyMemberKey,
  listRef,
  onMemberAction,
  onSetStatus,
  onUpdatePresence,
  isMicOn,
  isCameraOn,
  activeTab,
  goalsByUserId,
  seenNames,
  stripDismissed,
  isGoalFormOpen,
  goalFormFocusKey,
  onOpenGoalForm,
  onCloseGoalForm,
  onSetGoals,
  onToggleGoal,
  panelId,
  isFolded = false,
  onCollapse,
  collapseButtonRef,
}) => {
  const selfName = currentUser.displayName || currentUser.username;
  const confirmedPresence = myPresence ?? resolveStudyPresence({ status: myStatus });
  const handleUpdatePresence =
    onUpdatePresence ??
    (async (next: StudyPresence): Promise<CommandResult> => {
      onSetStatus(toLegacyStatus(next));
      return { ok: true };
    });
  const [busyGoalIds, setBusyGoalIds] = useState<ReadonlySet<string>>(() => new Set());
  const busyGoalIdsRef = useRef<Set<string>>(new Set());
  const editGoalsButtonRef = useRef<HTMLButtonElement | null>(null);
  const focusEditAfterSaveRef = useRef(false);

  const { mine, present, leftEarlier } = useMemo(
    () => goalRows(goalsByUserId, participants, currentUser.id, seenNames),
    [goalsByUserId, participants, currentUser.id, seenNames],
  );

  useEffect(() => {
    if (!focusEditAfterSaveRef.current || isGoalFormOpen || mine.length === 0) return;
    focusEditAfterSaveRef.current = false;
    if (!document.activeElement || document.activeElement === document.body) {
      editGoalsButtonRef.current?.focus();
    }
  }, [isGoalFormOpen, mine.length]);

  async function handleToggleGoal(goalId: string, done: boolean): Promise<void> {
    if (busyGoalIdsRef.current.has(goalId)) return;
    busyGoalIdsRef.current.add(goalId);
    setBusyGoalIds(new Set(busyGoalIdsRef.current));
    try {
      await onToggleGoal(goalId, done);
    } finally {
      busyGoalIdsRef.current.delete(goalId);
      setBusyGoalIds(new Set(busyGoalIdsRef.current));
    }
  }

  return (
    <aside
      id={panelId}
      inert={Boolean(isFolded && activeTab !== 'people')}
      className={`bg-surface-1 lg:border-r border-line flex-col min-h-0 min-w-0 overflow-hidden ${
        activeTab === 'people' ? 'flex' : 'hidden'
      } ${isFolded ? 'lg:hidden' : 'lg:flex'}`}
    >
      <div className="shrink-0 p-4 border-b border-line flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-bold text-fg flex items-center gap-2">
            <Users size={18} className="text-accent shrink-0" aria-hidden="true" />
            Participants
          </p>
          <p className="text-xs text-fg-muted mt-1">{visibleCount} visible in room</p>
        </div>
        {onCollapse && panelId && (
          <PeopleCollapseButton
            panelId={panelId}
            onCollapse={onCollapse}
            buttonRef={collapseButtonRef}
          />
        )}
      </div>

      <div
        ref={listRef}
        tabIndex={-1}
        className="flex-1 min-h-0 overflow-y-auto divide-y divide-line px-4 focus:outline-none"
      >
        {!isLurking && (
          <div className="py-4 space-y-3">
            <div className="flex items-center gap-2 min-w-0">
              <div className="size-10 shrink-0 rounded-full overflow-hidden bg-surface-3 border border-line">
                <img
                  src={currentUser.avatarUrl || undefined}
                  alt={selfName}
                  className="size-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-fg truncate" title={selfName}>
                  {selfName}
                </p>
                <p className="text-xs text-fg-muted truncate">
                  You
                  {(isHost || myRole === 'host') && (
                    <span className="text-primary ml-1">· Host</span>
                  )}
                  {myRole === 'moderator' && (
                    <span className="text-primary ml-1">· Moderator</span>
                  )}
                </p>
              </div>
            </div>

            <StudyPresenceControls
              key={roomId ?? 'default'}
              confirmedPresence={confirmedPresence}
              isUpdating={isUpdatingPresence}
              serverError={presenceError}
              onClearServerError={onClearPresenceError}
              onUpdatePresence={handleUpdatePresence}
            />

            <div className="flex items-center gap-4 text-xs">
              <span className={`inline-flex items-center gap-1 ${isMicOn ? 'text-fg' : 'text-fg-subtle'}`}>
                {isMicOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
                {isMicOn ? 'Mic on' : 'Mic off'}
              </span>
              <span className={`inline-flex items-center gap-1 ${isCameraOn ? 'text-fg' : 'text-fg-subtle'}`}>
                {isCameraOn ? <Video size={16} aria-hidden="true" /> : <VideoOff size={16} aria-hidden="true" />}
                {isCameraOn ? 'Cam on' : 'Cam off'}
              </span>
            </div>

            {isGoalFormOpen ? (
              <GoalForm
                key={goalFormFocusKey}
                initialGoals={mine}
                autoFocusFirst
                onSave={async (goals) => {
                  const res = await onSetGoals(goals);
                  if (res.ok) {
                    focusEditAfterSaveRef.current = true;
                    onCloseGoalForm();
                  }
                  return res;
                }}
                onCancel={onCloseGoalForm}
              />
            ) : mine.length > 0 ? (
              <GoalList
                goals={mine}
                isOwn
                isLurking={false}
                busyGoalIds={busyGoalIds}
                onToggleGoal={(id, done) => void handleToggleGoal(id, done)}
                onEditGoals={onOpenGoalForm}
                editButtonRef={editGoalsButtonRef}
              />
            ) : stripDismissed || activeTab === 'people' ? (
              <Button type="button" variant="soft" onClick={onOpenGoalForm} className="w-full">
                Set goals
              </Button>
            ) : null}

            <div className="pt-3 border-t border-line">
              <StudyPlanEntry currentUser={currentUser} layout="stacked" />
            </div>
          </div>
        )}

        {participants.map((p) => {
          const presence = resolveStudyPresence(p);
          const name = p.displayName || p.username;
          const pGoals = present[p.userId];
          const roleLabel =
            p.role === 'host' ? 'Host' : p.role === 'moderator' ? 'Moderator' : null;
          return (
            <div key={p.userId} className="py-4 space-y-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="size-10 shrink-0 rounded-full overflow-hidden bg-surface-3 border border-line">
                  <img
                    src={p.avatarUrl || undefined}
                    alt={name}
                    className="size-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-fg truncate" title={name}>
                    {name}
                  </p>
                  <p className="text-xs text-fg-muted truncate">
                    {roleLabel ? (
                      <>
                        <span className="text-primary">{roleLabel}</span>
                        {p.headline ? ` · ${p.headline}` : ''}
                      </>
                    ) : (
                      p.headline || 'In session'
                    )}
                  </p>
                </div>
                {onMemberAction && (
                  <MemberMenu
                    myUserId={currentUser.id}
                    myRole={myRole}
                    target={{ userId: p.userId, name, role: p.role }}
                    disabled={busyMemberKey === `member:${p.userId}`}
                    onAction={(action, triggerEl) =>
                      onMemberAction(action, { userId: p.userId, name, role: p.role }, triggerEl)
                    }
                  />
                )}
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                {p.connected ? (
                  <PresenceBadge availability={presence.availability} />
                ) : (
                  <Badge variant="warning">Reconnecting...</Badge>
                )}
                <span className={`inline-flex items-center gap-1 text-xs ${p.isMicOn ? 'text-fg' : 'text-fg-subtle'}`}>
                  {p.isMicOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
                  {p.isMicOn ? 'Mic' : 'Muted'}
                </span>
              </div>

              {p.connected && presence.activity && (
                <p className="text-xs text-fg-muted truncate" title={presence.activity}>
                  {presence.activity}
                </p>
              )}

              {pGoals && pGoals.length > 0 && <GoalList goals={pGoals} />}
            </div>
          );
        })}

        {leftEarlier.length > 0 && (
          <div className="py-4 space-y-3">
            <p className="text-xs font-bold text-fg-muted">Left earlier</p>
            <div className="space-y-3">
              {leftEarlier.map((entry) => (
                <div key={entry.userId} className="space-y-1">
                  <p className="text-sm font-bold text-fg truncate" title={entry.name}>
                    {entry.name}
                  </p>
                  <GoalList goals={entry.goals} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
