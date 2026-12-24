import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, LoaderCircle } from 'lucide-react';
import type { RoomPreviewResponse } from '@nexus/contracts';
import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';
import { Switch } from '../../../components/ui/switch';
import { getPreference, setPreference } from '../../../lib/preferences';
import { getRoomPreview } from '../../../services/roomService';
import { refusalText } from '../state/entry';

interface RoomPreviewProps {
  room: string;
  isJoiningRoomId: string | null;
  errorMessage: string;
  onJoin: (roomId: string, camera: boolean, microphone: boolean) => void;
  onWatch: (roomId: string) => void;
  onBackToRooms: () => void;
  onResolvedSlug: (slug: string) => void;
}

export const RoomPreview: React.FC<RoomPreviewProps> = ({
  room,
  isJoiningRoomId,
  errorMessage,
  onJoin,
  onWatch,
  onBackToRooms,
  onResolvedSlug,
}) => {
  const [camera, setCamera] = useState(() => getPreference('camera', false));
  const [microphone, setMicrophone] = useState(() => getPreference('microphone', false));
  const [now, setNow] = useState(() => Date.now());
  const queryClient = useQueryClient();

  const query = useQuery<RoomPreviewResponse>({
    queryKey: ['rooms', 'preview', room],
    queryFn: () => getRoomPreview(room),
    retry: false,
    refetchInterval: 5_000,
  });

  useEffect(() => {
    if (!query.data?.preview?.slug) return;
    const slug = query.data.preview.slug;
    if (slug !== room) {
      queryClient.setQueryData(['rooms', 'preview', slug], query.data);
      onResolvedSlug(slug);
    }
  }, [onResolvedSlug, query.data, queryClient, room]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const preview = query.data?.preview;
  const join = query.data?.join;
  const silent = query.data?.silent;

  const timerText = useMemo(() => {
    if (!preview?.timer || preview.timer.status !== 'running' || preview.timer.endsAt === null) return null;
    const offset = preview.serverTime - query.dataUpdatedAt;
    const serverNow = now + offset;
    const remaining = Math.max(0, preview.timer.endsAt - serverNow);
    const minutes = Math.floor(remaining / 60_000);
    const seconds = Math.floor((remaining % 60_000) / 1_000);
    const name =
      preview.timer.cycleType === 'focus'
        ? 'Focus'
        : preview.timer.cycleType === 'short_break'
          ? 'Short break'
          : 'Long break';
    return `${name}, ${minutes}:${String(seconds).padStart(2, '0')} left`;
  }, [now, preview]);

  if (query.isLoading) {
    return (
      <Card aria-busy="true" className="max-w-[560px] mx-auto min-h-[420px] flex flex-col items-center justify-center gap-4">
        <div className="flex items-center gap-3">
          <LoaderCircle className="animate-spin text-primary" size={18} aria-hidden="true" />
          <span className="text-sm text-fg-muted">Loading room...</span>
        </div>
        <Button key="back" type="button" variant="ghost" onClick={onBackToRooms}>Back to rooms</Button>
      </Card>
    );
  }

  if (query.isError && !query.data) {
    const status = (query.error as { status?: number }).status;
    const code = (query.error as { code?: string }).code;
    if (status === 404 || code === 'ROOM_NOT_FOUND') {
      return (
        <Card className="max-w-[560px] mx-auto mt-12 space-y-4">
          <p className="text-base text-fg">We could not find this room.</p>
          <Button key="back" type="button" variant="ghost" onClick={onBackToRooms}>Back to rooms</Button>
        </Card>
      );
    }
    return (
      <Card className="max-w-[560px] mx-auto mt-12 space-y-4">
        <p className="text-base text-fg">We could not load this room.</p>
        <Button type="button" variant="secondary" onClick={() => void query.refetch()}>Try again</Button>
        <Button key="back" type="button" variant="ghost" onClick={onBackToRooms}>Back to rooms</Button>
      </Card>
    );
  }

  if (!preview) {
    const code = (join?.code ?? silent?.code) as Parameters<typeof refusalText>[0] | null;
    return (
      <Card className="max-w-[560px] mx-auto mt-12 space-y-4">
        {code && <p className="text-base text-fg">{refusalText(code)}</p>}
        <Button key="back" type="button" variant="ghost" onClick={onBackToRooms}>Back to rooms</Button>
      </Card>
    );
  }

  const stateText =
    preview.state === 'focusing' ? 'Focusing' : preview.state === 'break' ? 'On a break' : 'Open';
  const phaseText =
    preview.phase === 'PROBLEM'
      ? 'Problem'
      : preview.phase === 'DISCUSSION'
        ? 'Discussion'
        : preview.phase === 'SOLUTION'
          ? 'Solution'
          : preview.phase === 'SUMMARY'
            ? 'Summary'
            : 'Chill room';

  const isJoining =
    isJoiningRoomId === (query.data?.roomId ?? room) ||
    isJoiningRoomId === room;
  const roomId = query.data?.roomId ?? room;

  return (
    <Card className="max-w-[560px] mx-auto space-y-6">
      <div className="space-y-2">
        <p className="text-sm text-fg-muted">Study room</p>
        <h2 className="text-2xl font-display font-bold text-fg">{preview.title}</h2>
        <p className="text-sm text-fg-muted">Hosted by {preview.hostName}</p>
        {preview.description && <p className="text-sm text-fg-muted max-w-prose">{preview.description}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {preview.topic && <span className="h-6 px-2 rounded-full bg-surface-2 text-xs text-fg">{preview.topic}</span>}
        <span className="h-6 px-2 rounded-full bg-surface-2 text-xs text-fg">{preview.difficultyLevel}</span>
        <span className="h-6 px-2 rounded-full bg-surface-2 text-xs text-fg">
          {preview.roomType === 'chill' ? 'Chill' : 'Mixed'}
        </span>
      </div>
      <dl className="grid grid-cols-[96px_1fr] gap-2 text-sm">
        <dt className="text-fg-muted">State</dt><dd className="font-bold text-fg">{stateText}</dd>
        <dt className="text-fg-muted">Phase</dt><dd className="font-bold text-fg">{preview.phase === null ? 'Chill room' : phaseText}</dd>
        {timerText && <><dt className="text-fg-muted">Timer</dt><dd className="font-bold text-fg">{timerText}</dd></>}
        <dt className="text-fg-muted">People</dt><dd className="font-bold text-fg">{preview.participantCount} of {preview.maxCapacity} people online</dd>
      </dl>
      <p className="text-sm text-fg-muted">You see the chat only after joining.</p>
      <div className="border-t border-line" />

      {errorMessage && (
        <div role="alert" className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex gap-2 text-sm">
          <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-bold text-fg">Camera</span>
          <Switch
            checked={camera}
            disabled={!join?.allowed}
            onCheckedChange={(value) => {
              setCamera(value);
              setPreference('camera', value);
            }}
            aria-label="Camera"
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-bold text-fg">Microphone</span>
          <Switch
            checked={microphone}
            disabled={!join?.allowed}
            onCheckedChange={(value) => {
              setMicrophone(value);
              setPreference('microphone', value);
            }}
            aria-label="Microphone"
          />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <Button
          type="button"
          variant="default"
          disabled={isJoining || !join?.allowed}
          aria-describedby={!join?.allowed ? 'join-refusal' : undefined}
          onClick={() => onJoin(roomId, camera, microphone)}
        >
          {isJoining ? 'Joining...' : 'Join room'}
        </Button>
        <Button
          type="button"
          variant="soft"
          disabled={isJoining || !silent?.allowed}
          onClick={() => onWatch(roomId)}
        >
          Watch silently
        </Button>
      </div>
      {!join?.allowed && join?.code && (
        <p id="join-refusal" className="text-sm text-fg-muted">{refusalText(join.code)}</p>
      )}
      <p className="text-xs text-fg-muted">The room sees that someone is watching, but not who. You cannot write, react, speak or turn on your camera, and it does not count as study time.</p>
      <Button key="back" type="button" variant="ghost" onClick={onBackToRooms}>Back to rooms</Button>
    </Card>
  );
};
