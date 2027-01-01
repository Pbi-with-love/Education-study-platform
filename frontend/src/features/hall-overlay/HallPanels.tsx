import { SeatOverflow } from '../hall/SeatOverflow';
import * as React from 'react';
import { Check, Plus } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../components/ui/sheet';
import { Switch } from '../../components/ui/switch';
import { cn } from '../../lib/utils';
import './hall-panels.css';
import { formatNowLine, formatOccupancy, friendLocationLabel, getAvatarInitials } from './rules';
import type {
  HallActionState,
  HallCurrentSession,
  HallDiscoveryState,
  HallFilteredFriend,
  HallEntryControls,
  HallPanel,
  HallPreviewModel,
  HallPreviewState,
  HallStudyPlanItem,
  HallVisibility,
} from './types';

interface HallPanelsProps {
  activePanel: HallPanel | null;
  isDesktop: boolean;
  preview: HallPreviewState;
  previewModel: HallPreviewModel;
  previewOverflow?: number;
  actionState: HallActionState;
  entryControls?: HallEntryControls;
  currentSession: HallCurrentSession | null;
  friendQuery: string;
  filteredFriends: readonly HallFilteredFriend[];
  friendDiscovery: HallDiscoveryState;
  myTableVisibility: HallVisibility | null;
  myTableVisibilityPending?: boolean;
  myTableVisibilityError?: string | null;
  selfLabel: string;
  reducedMotion: boolean;
  studyPlanItems: readonly HallStudyPlanItem[];
  onClose: () => void;
  onOpenPanel: (panel: HallPanel) => void;
  onCloseAutoFocus: (event: Event) => void;
  onSit: (roomId: string, disclosed?: HallVisibility) => void;
  onWatch: (roomId: string) => void;
  onOtherTables: () => void;
  onLeaveCurrentTable: (roomId: string) => void;
  onRetryPreview: (roomId?: string) => void;
  onFriendQueryChange: (query: string) => void;
  onRetryFriends: () => void;
  onPreviewFriendTable: (roomId: string) => void;
  onOpenFriendProfile: (userId: string) => void;
  onFindStudyBuddies: () => void;
  onMyTableVisibilityChange: (visibility: HallVisibility) => void;
  onRetryMyTableVisibility?: () => void;
  onNavigate: (destination: 'dashboard' | 'rooms' | 'profile') => void;
  onReducedMotionChange: (reduced: boolean) => void;
  onEditAvatar: () => void;
  onTurnCamera: (direction: 'left' | 'right') => void;
  onRecenter: () => void;
  onToggleStudyPlanItem: (id: string) => void;
  onAddStudyPlanItem: (text: string) => void;
  studyPlanSlot?: React.ReactNode;
  rejoinSlot?: React.ReactNode;
  navItems?: readonly { id: string; label: string }[];
  onNavigateItem?: (id: string) => void;
  sharedWalking?: boolean;
  online?: boolean;
  friendsStatus?: 'idle' | 'loading' | 'ready' | 'error' | 'missing';
  prefsStatus?: 'idle' | 'loading' | 'ready' | 'error' | 'missing';
  entryNote?: string | null;
  onOpenRoomPage?: (roomId: string) => void;
}

const BANNER_STYLE: Record<'info' | 'warning' | 'danger', string> = {
  info: 'bg-info-tint text-fg border border-line',
  warning: 'bg-warning-tint text-fg border border-line',
  danger: 'bg-danger-tint text-fg border border-line',
};

const BANNER_TITLE_STYLE: Record<'info' | 'warning' | 'danger', string> = {
  info: 'text-info',
  warning: 'text-warning',
  danger: 'text-danger',
};

export const HallPanels: React.FC<HallPanelsProps> = ({
  activePanel,
  isDesktop,
  preview,
  previewModel,
  previewOverflow = 0,
  actionState,
  entryControls,
  currentSession,
  friendQuery,
  filteredFriends,
  friendDiscovery,
  myTableVisibility,
  myTableVisibilityPending,
  myTableVisibilityError,
  selfLabel,
  reducedMotion,
  studyPlanItems,
  onClose,
  onOpenPanel,
  onCloseAutoFocus,
  onSit,
  onWatch,
  onOtherTables,
  onLeaveCurrentTable,
  onRetryPreview,
  onFriendQueryChange,
  onRetryFriends,
  onPreviewFriendTable,
  onOpenFriendProfile,
  onFindStudyBuddies,
  onMyTableVisibilityChange,
  onRetryMyTableVisibility,
  onNavigate,
  onReducedMotionChange,
  onEditAvatar,
  onTurnCamera,
  onRecenter,
  onToggleStudyPlanItem,
  onAddStudyPlanItem,
  studyPlanSlot,
  rejoinSlot,
  navItems,
  onNavigateItem,
  sharedWalking = false,
  online = true,
  friendsStatus,
  prefsStatus,
  entryNote,
  onOpenRoomPage,
}) => {
  const friendSearchId = React.useId();
  const visibilityId = React.useId();
  const planInputId = React.useId();
  const [newPlanText, setNewPlanText] = React.useState('');

  const side = isDesktop ? 'right' : 'bottom';
  const sheetClassName = isDesktop
    ? 'top-20 right-6 bottom-auto h-auto max-h-[calc(100dvh-6rem)] w-[376px] max-w-[calc(100vw-3rem)] rounded-2xl border border-line bg-surface-1 p-6 overflow-y-auto scroll-pb-4'
    : 'inset-x-0 bottom-0 h-auto max-h-[78dvh] max-[360px]:max-h-[85dvh] rounded-t-2xl border-t border-line bg-surface-1 p-4 pb-6 overflow-y-auto scroll-pb-4';

  const handlePlanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPlanText.trim();
    if (!trimmed) return;
    onAddStudyPlanItem(trimmed);
    setNewPlanText('');
  };

  return (
    <Sheet
      open={activePanel !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side={side}
        data-side={side}
        data-hall-reduced-motion={reducedMotion || undefined}
        data-hall-no-scrim={
          isDesktop && activePanel !== 'nav' && activePanel !== 'avatar' ? '' : undefined
        }
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
        style={{
          ...(isDesktop && { top: 'var(--hall-panel-top, 5rem)', bottom: 'auto', right: '1.5rem' }),
          ...(reducedMotion && { animation: 'none', transition: 'none' }),
        }}
        className={cn(
          sheetClassName,
          isDesktop &&
            activePanel === 'preview' &&
            'max-xl:[--hall-panel-top:8.5rem] max-xl:max-h-[calc(100dvh-10rem)]',
        )}
      >
        {activePanel === 'preview' && (
          <PreviewPanelBody
            preview={preview}
            previewModel={previewModel}
            previewOverflow={previewOverflow}
            actionState={actionState}
            entryControls={entryControls}
            currentSession={currentSession}
            online={online}
            entryNote={entryNote}
            onClose={onClose}
            onSit={onSit}
            onWatch={onWatch}
            onOtherTables={onOtherTables}
            onLeaveCurrentTable={onLeaveCurrentTable}
            onRetryPreview={onRetryPreview}
            onOpenRoomPage={onOpenRoomPage}
          />
        )}

        {activePanel === 'friends' && (
          <div className="flex flex-col gap-4">
            <SheetHeader className="flex-row items-start justify-between gap-4">
              <div className="min-w-0">
                <SheetTitle>Friends</SheetTitle>
                <SheetDescription>
                  See study buddies and public tables they share.
                </SheetDescription>
              </div>
              <Button type="button" variant="ghost" onClick={onClose}>
                Close
              </Button>
            </SheetHeader>

            <div>
              <Label htmlFor={friendSearchId} className="mb-2">
                Search my friends
              </Label>
              <Input
                id={friendSearchId}
                type="search"
                value={friendQuery}
                onChange={(e) => onFriendQueryChange(e.target.value)}
                placeholder="Name or public table"
              />
            </div>

            {friendsStatus === 'missing' ? (
              <div className="rounded-xl bg-surface-2 p-4 space-y-3">
                <p className="text-sm text-fg-muted">
                  Friends’ tables aren’t available yet.
                </p>
                <Button type="button" variant="secondary" onClick={onFindStudyBuddies}>
                  People
                </Button>
              </div>
            ) : !online ? (
              <div role="status" className="rounded-xl bg-surface-2 p-4 text-sm text-fg-muted">
                You’re offline.
              </div>
            ) : friendDiscovery.status === 'pending' ? (
              <div role="status" className="py-4 text-sm text-fg-muted">
                Loading friends…
              </div>
            ) : friendDiscovery.status === 'error' ? (
              <div role="alert" className="rounded-xl bg-danger-tint p-4 space-y-2">
                <p className="text-sm font-bold text-danger">
                  {friendDiscovery.errorMessage || "Couldn't load friends."}
                </p>
                <Button type="button" variant="secondary" onClick={onRetryFriends}>
                  Retry
                </Button>
              </div>
            ) : filteredFriends.length === 0 ? (
              <div className="py-3 flex flex-col items-start gap-2">
                <p className="text-sm text-fg-muted">No friends match your search.</p>
                {friendQuery.trim() !== '' && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => onFriendQueryChange('')}
                  >
                    Clear search
                  </Button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-line border-y border-line">
                {filteredFriends.map(({ friend, permittedTable }) => (
                  <li
                    key={friend.userId}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-fg break-words" title={friend.displayName}>
                        {friend.displayName}
                      </p>
                      <p className="text-xs text-fg-muted break-words">
                        {friendLocationLabel(permittedTable, friendsStatus === 'error')}
                      </p>
                    </div>
                    {permittedTable ? (
                      <Button
                        type="button"
                        variant="soft"
                        aria-label={`Preview ${permittedTable.title} with ${friend.displayName}`}
                        onClick={() => onPreviewFriendTable(permittedTable.roomId)}
                      >
                        Preview
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={`Profile of ${friend.displayName}`}
                        onClick={() => onOpenFriendProfile(friend.userId)}
                      >
                        Profile
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {prefsStatus !== 'missing' && (
              <div className="pt-1">
                <Label htmlFor={visibilityId} className="mb-2">
                  My table visibility
                </Label>
                <Select
                  value={myTableVisibility ?? ''}
                  onValueChange={(v) => onMyTableVisibilityChange(v as HallVisibility)}
                  disabled={myTableVisibilityPending || !online}
                >
                  <SelectTrigger id={visibilityId} aria-label="My table visibility">
                    <SelectValue placeholder="Not set" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="public">Public</SelectItem>
                    <SelectItem value="private">Private</SelectItem>
                  </SelectContent>
                </Select>
                <p className="mt-2 text-sm text-fg-muted">
                  Friends only see your current table when it is public and your visibility is Public.
                </p>
                {myTableVisibilityError && (
                  <div
                    role="alert"
                    className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-danger-tint p-3"
                  >
                    <span className="text-sm font-bold text-danger">{myTableVisibilityError}</span>
                    {onRetryMyTableVisibility && (
                      <Button type="button" variant="secondary" onClick={onRetryMyTableVisibility}>
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}

            <Button type="button" variant="secondary" className="w-full" onClick={onFindStudyBuddies}>
              Find study buddies
            </Button>
          </div>
        )}

        {activePanel === 'nav' && (
          <div className="flex flex-col gap-4">
            <SheetHeader className="flex-row items-start justify-between gap-4">
              <div className="min-w-0">
                <SheetTitle>Nexus</SheetTitle>
                <SheetDescription>Reading Hall navigation</SheetDescription>
              </div>
              <Button type="button" variant="ghost" onClick={onClose}>
                Close
              </Button>
            </SheetHeader>

            <nav aria-label="Nexus sections" className="flex flex-col gap-2">
              {navItems ? (
                navItems.map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    variant="secondary"
                    className="justify-start"
                    onClick={() => onNavigateItem?.(item.id)}
                  >
                    {item.label}
                  </Button>
                ))
              ) : (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    className="justify-start"
                    onClick={() => onNavigate('dashboard')}
                  >
                    Dashboard
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="justify-start"
                    onClick={() => onNavigate('rooms')}
                  >
                    Rooms
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="justify-start"
                    onClick={() => onNavigate('profile')}
                  >
                    Profile
                  </Button>
                </>
              )}
              {/* The app's own plan entry opens its editor itself: one tap. */}
              {studyPlanSlot ?? (
                <Button
                  type="button"
                  variant="secondary"
                  className="justify-start"
                  onClick={() => onOpenPanel('plan')}
                >
                  My study plan
                </Button>
              )}
            </nav>

            {!isDesktop && rejoinSlot && (
              <div className="border-t border-line pt-4">{rejoinSlot}</div>
            )}

            <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
              <div>
                <p className="text-sm font-bold text-fg">Reduce motion</p>
                <p className="text-xs text-fg-muted">Calm hall movement and panel transitions.</p>
              </div>
              <Switch
                aria-label="Reduce motion"
                checked={reducedMotion}
                onCheckedChange={onReducedMotionChange}
              />
            </div>
          </div>
        )}

        {activePanel === 'avatar' && (
          <div className="flex flex-col gap-4">
            <SheetHeader className="flex-row items-start justify-between gap-4">
              <div className="min-w-0">
                <SheetTitle>Your avatar</SheetTitle>
                <SheetDescription>How others see you in the Reading Hall.</SheetDescription>
              </div>
              <Button type="button" variant="ghost" onClick={onClose}>
                Close
              </Button>
            </SheetHeader>

            <div className="flex items-center gap-4 rounded-xl bg-surface-2 p-4">
              <div
                aria-hidden="true"
                className="flex size-16 shrink-0 items-center justify-center rounded-full border-2 border-primary bg-surface-3 text-xl font-bold text-fg"
              >
                {getAvatarInitials(selfLabel)}
              </div>
              <div className="min-w-0">
                <p className="text-base font-bold text-fg break-words">{selfLabel}</p>
                <p className="text-xs text-fg-muted">Hall explorer</p>
              </div>
            </div>

            <p className="text-sm text-fg-muted">
              {sharedWalking
                ? 'Others see an unnamed avatar while you walk around the hall. Your name appears once you sit at a table.'
                : 'Only you can see yourself walking. Your name appears once you sit at a table.'}
            </p>

            <Button type="button" variant="default" size="lg" className="w-full" onClick={onEditAvatar}>
              Edit avatar
            </Button>
          </div>
        )}

        {activePanel === 'view' && (
          <div className="flex flex-col gap-4">
            <SheetHeader className="flex-row items-start justify-between gap-4">
              <div className="min-w-0">
                <SheetTitle>View</SheetTitle>
                <SheetDescription>Adjust the hall camera and motion.</SheetDescription>
              </div>
              <Button type="button" variant="ghost" onClick={onClose}>
                Close
              </Button>
            </SheetHeader>

            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="secondary" onClick={() => onTurnCamera('left')}>
                Turn left
              </Button>
              <Button type="button" variant="secondary" onClick={() => onTurnCamera('right')}>
                Turn right
              </Button>
            </div>
            <Button type="button" variant="secondary" className="w-full" onClick={onRecenter}>
              Reset the view
            </Button>

            <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
              <div>
                <p className="text-sm font-bold text-fg">Reduce motion</p>
                <p className="text-xs text-fg-muted">Calm hall movement and panel transitions.</p>
              </div>
              <Switch
                aria-label="Reduce motion"
                checked={reducedMotion}
                onCheckedChange={onReducedMotionChange}
              />
            </div>
          </div>
        )}

        {activePanel === 'plan' && (
          <div className="flex flex-col gap-4">
            <SheetHeader className="flex-row items-start justify-between gap-4">
              <div className="min-w-0">
                <SheetTitle>My study plan</SheetTitle>
                <SheetDescription>Private checklist for this study session.</SheetDescription>
              </div>
              <Button type="button" variant="ghost" onClick={onClose}>
                Close
              </Button>
            </SheetHeader>

            {studyPlanSlot ?? (
              <>
                <form onSubmit={handlePlanSubmit} className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <Label htmlFor={planInputId} className="mb-2">
                      Add a goal
                    </Label>
                    <Input
                      id={planInputId}
                      type="text"
                      value={newPlanText}
                      onChange={(e) => setNewPlanText(e.target.value)}
                      placeholder="Read 15 pages"
                    />
                  </div>
                  <Button type="submit" variant="secondary" aria-label="Add goal" size="icon">
                    <Plus className="size-4" aria-hidden="true" />
                  </Button>
                </form>

                {studyPlanItems.length === 0 ? (
                  <p className="text-sm text-fg-muted">No study goals yet.</p>
                ) : (
                  <ul className="divide-y divide-line border-y border-line">
                    {studyPlanItems.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onToggleStudyPlanItem(item.id)}
                          className="flex min-h-11 w-full items-center gap-3 py-2 text-left text-sm text-fg enabled:hover:text-primary"
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'flex size-6 shrink-0 items-center justify-center rounded-lg border',
                              item.done
                                ? 'border-primary bg-primary text-primary-ink'
                                : 'border-control bg-surface-2 text-transparent',
                            )}
                          >
                            <Check className="size-4" />
                          </span>
                          <span className={cn('flex-1 break-words', item.done && 'line-through text-fg-muted')}>
                            {item.text}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
};

interface PreviewPanelBodyProps {
  preview: HallPreviewState;
  previewModel: HallPreviewModel;
  previewOverflow?: number;
  actionState: HallActionState;
  entryControls?: HallEntryControls;
  currentSession: HallCurrentSession | null;
  online: boolean;
  entryNote?: string | null;
  onClose: () => void;
  onSit: (roomId: string, disclosed?: HallVisibility) => void;
  onWatch: (roomId: string) => void;
  onOtherTables: () => void;
  onLeaveCurrentTable: (roomId: string) => void;
  onRetryPreview: (roomId?: string) => void;
  onOpenRoomPage?: (roomId: string) => void;
}

const PreviewPanelBody: React.FC<PreviewPanelBodyProps> = ({
  preview,
  previewModel,
  previewOverflow = 0,
  actionState,
  entryControls,
  currentSession,
  online,
  entryNote,
  onClose,
  onSit,
  onWatch,
  onOtherTables,
  onLeaveCurrentTable,
  onRetryPreview,
  onOpenRoomPage,
}) => {
  if (previewModel.status === 'loading') {
    return (
      <div className="flex flex-col gap-4">
        <SheetHeader className="flex-row items-start justify-between gap-4">
          <div className="min-w-0">
            <SheetTitle>Loading table…</SheetTitle>
            <SheetDescription>Fetching live table details.</SheetDescription>
          </div>
          <Button type="button" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </SheetHeader>
        <div role="status" className="py-4 text-sm text-fg-muted">
          Loading preview…
        </div>
      </div>
    );
  }

  if (previewModel.status === 'unavailable' || previewModel.status === 'idle' || !previewModel.data) {
    const unavailable = preview.status === 'unavailable';
    return (
      <div className="flex flex-col gap-4">
        <SheetHeader className="flex-row items-start justify-between gap-4">
          <div className="min-w-0">
            <SheetTitle>Table preview</SheetTitle>
            <SheetDescription>
              {unavailable ? 'Live details could not be loaded.' : 'Select a table to preview.'}
            </SheetDescription>
          </div>
          <Button type="button" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </SheetHeader>

        {unavailable && (
          <div role="alert" className="rounded-xl bg-danger-tint p-4 space-y-3">
            <p className="text-sm font-bold text-danger">
              {preview.errorMessage ?? 'Table preview is unavailable.'}
            </p>
            <p className="text-sm text-fg-muted">
              Live occupancy and permissions could not be loaded right now.
            </p>
            <div className="flex flex-wrap gap-2">
              {preview.retryable !== false && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => onRetryPreview(preview.roomId)}
                >
                  Retry
                </Button>
              )}
              <Button type="button" variant="secondary" onClick={onOtherTables}>
                Other tables
              </Button>
              {onOpenRoomPage && preview.roomId && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => onOpenRoomPage(preview.roomId!)}
                >
                  Open room page
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  const data = previewModel.data;
  const isPendingSit =
    previewModel.isPending && actionState.status === 'pending' && actionState.intent === 'sit';
  const isPendingWatch =
    previewModel.isPending && actionState.status === 'pending' && actionState.intent === 'watch';

  // One value decides both what is shown and what a click may save.
  const shownChoice = previewModel.canSit || previewModel.isPending ? entryControls?.choice ?? undefined : undefined;

  return (
    <div className="flex flex-col gap-4">
      <SheetHeader className="flex-row items-start justify-between gap-4">
        <div className="min-w-0">
          <SheetTitle className="break-words">{data.title}</SheetTitle>
          <SheetDescription className="break-words">
            {[data.subject.trim(), data.visibility === 'public' ? 'Public' : 'Private']
              .filter(Boolean)
              .join(' · ')}
          </SheetDescription>
        </div>
        <Button type="button" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </SheetHeader>

      <dl className="divide-y divide-line border-y border-line">
        <div className="flex items-center justify-between gap-4 py-3 text-sm">
          <dt className="text-fg-muted">People</dt>
          <dd className="font-bold text-fg tabular-nums text-right">
            {formatOccupancy(data.onlineCount, data.maxCapacity)}
            {previewOverflow > 0 && <span className="ml-2"><SeatOverflow count={previewOverflow} /></span>}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-3 text-sm">
          <dt className="text-fg-muted">Now</dt>
          <dd className="font-bold text-fg tabular-nums text-right">
            {formatNowLine(data.phase, data.remainingText)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-3 text-sm">
          <dt className="text-fg-muted">Host</dt>
          <dd className="font-bold text-fg break-words text-right">{data.hostName}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-3 text-sm">
          <dt className="text-fg-muted">Table visibility</dt>
          <dd className="font-bold text-fg text-right">
            {data.visibility === 'public' ? 'Public' : 'Private'}
          </dd>
        </div>
        {(previewModel.viewerCount > 0 || previewModel.visibleViewerNames.length > 0) && (
          <div className="flex items-center justify-between gap-4 py-3 text-sm">
            <dt className="text-fg-muted">Viewers</dt>
            <dd className="font-bold text-fg break-words text-right">
              {data.isHost && previewModel.visibleViewerNames.length > 0
                ? previewModel.visibleViewerNames.join(', ')
                : `${previewModel.viewerCount} watching`}
            </dd>
          </div>
        )}
      </dl>

      {previewModel.banner && (
        <div
          role={previewModel.banner.tone === 'info' ? 'status' : 'alert'}
          className={cn('rounded-xl p-3 space-y-2', BANNER_STYLE[previewModel.banner.tone])}
        >
          <p className={cn('text-sm font-bold', BANNER_TITLE_STYLE[previewModel.banner.tone])}>
            {previewModel.banner.message}
          </p>
          <div className="flex flex-wrap gap-2">
            {previewModel.banner.offerLeave && currentSession && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => onLeaveCurrentTable(currentSession.roomId)}
              >
                Leave {currentSession.roomTitle}
              </Button>
            )}
            {previewModel.banner.offerOtherTables && (
              <Button type="button" variant="secondary" onClick={onOtherTables}>
                Other tables
              </Button>
            )}
          </div>
        </div>
      )}

      {previewModel.isPending && (
        <p role="status" className="text-sm text-fg-muted">
          {isPendingWatch ? `Opening ${data.title}…` : `Joining ${data.title}…`}
        </p>
      )}

      {entryControls && shownChoice && (
        <fieldset className="space-y-2" disabled={!online || previewModel.isPending}>
          <legend className="text-sm font-bold">Who can find your table?</legend>
          <div className="flex flex-wrap gap-2">
            {(['public', 'private'] as const).map((visibility) => (
              <label key={visibility} className="flex min-h-11 items-center gap-2 rounded-xl bg-surface-2 px-3 text-sm hover:bg-surface-3">
                <input
                  type="radio"
                  name="first-seat-visibility"
                  checked={shownChoice === visibility}
                  onChange={() => entryControls.onChoice(visibility)}
                  className="accent-primary"
                />
                {visibility === 'public' ? 'Public' : 'Private'}
              </label>
            ))}
          </div>
          <p aria-live="polite" className="text-sm text-fg-muted">
            {shownChoice === 'public'
              ? 'Any eligible signed-in learner sees your name on your seat at public tables, and friends who follow you back see your table.'
              : 'The hall shows your seat without a name, and friends do not see your table.'}
          </p>
          <p className="text-sm text-fg-muted">You can change this later under Friends.</p>
        </fieldset>
      )}
      <p className="text-sm text-fg-muted">
        {entryControls?.savingFailed && 'Hall visibility is unconfirmed. An earlier Public setting may still apply. '}
        {entryControls?.visibility === 'public' && !entryControls.choice
          && 'Eligible signed-in learners and your friends can find you at a public table in the hall. '}
        Everyone in the room, including silent watchers, can see your name when you sit. Mic and camera start off.
      </p>

      {!online && (
        <p role="status" className="text-sm font-bold text-warning">
          You’re offline.
        </p>
      )}

      {entryNote && (
        <p className="text-sm text-fg-muted">{entryNote}</p>
      )}

      <div className="flex flex-col gap-2">
        {previewModel.isPending && entryControls && (
          <Button type="button" variant="secondary" onClick={entryControls.onCancel}>
            Cancel entry
          </Button>
        )}
        <Button
          type="button"
          variant="default"
          size="lg"
          className="w-full"
          disabled={!online || !previewModel.canSit}
          onClick={() => (shownChoice ? onSit(data.roomId, shownChoice) : onSit(data.roomId))}
        >
          {isPendingSit ? 'Joining…' : 'Sit down'}
        </Button>

        {previewModel.showWatchOption && (
          <>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="w-full"
              disabled={!online || !previewModel.canWatch}
              onClick={() => onWatch(data.roomId)}
            >
              {isPendingWatch ? 'Joining…' : 'Watch silently'}
            </Button>
            <p className="text-sm text-fg-muted">
              If you watch, the host sees your name. You can hear audio and see cameras only.
            </p>
          </>
        )}

        {onOpenRoomPage && (
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => onOpenRoomPage(data.roomId)}
          >
            Open room page
          </Button>
        )}
      </div>
    </div>
  );
};
