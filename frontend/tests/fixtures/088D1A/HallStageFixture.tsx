import * as React from 'react';
import { Bell } from 'lucide-react';
import { Button } from '../../../src/components/ui/button';
import { HallStage, type HallTable, type Loaded } from '../../../src/features/hall-integration/view';
import type { HallPanel, HallPreviewState } from '../../../src/features/hall-overlay';
import { FIXTURE_LOOK, FIXTURE_TABLES } from './sampleData';

type Scenario = 'default' | 'empty' | 'stale' | 'loading' | 'error' | 'offline' | 'missing';

function parseParams() {
  const params = new URLSearchParams(window.location.search);
  const scenario = (params.get('scenario') as Scenario) || 'default';
  const reduced = params.get('reduced') === '1';
  const panelParam = params.get('panel');
  const panel: HallPanel | null =
    panelParam && ['preview', 'friends', 'nav', 'avatar', 'view', 'plan'].includes(panelParam)
      ? (panelParam as HallPanel)
      : null;
  return { scenario, reduced, panel };
}

function buildPreview(tables: HallTable[], openRoomId: string | null): HallPreviewState {
  if (!openRoomId) return { status: 'idle', roomId: null, data: null };
  const table = tables.find((t) => t.roomId === openRoomId);
  if (!table) return { status: 'idle', roomId: null, data: null };
  return {
    status: 'ready',
    roomId: table.roomId,
    data: {
      roomId: table.roomId,
      title: table.title,
      subject: table.topic ?? 'General',
      visibility: 'public',
      hostName: table.hostName,
      onlineCount: table.online,
      maxCapacity: table.capacity,
      phase: table.state === 'focusing' ? 'focus' : table.state,
      remainingText: table.state === 'focusing' ? '24:00 left' : undefined,
      join: { allowed: table.online < table.capacity, code: table.online < table.capacity ? null : 'ROOM_FULL' },
      silent: { allowed: true, code: null },
      previewEnabled: true,
      viewerCount: 0,
      isHost: false,
    },
  };
}

export const HallStageFixture: React.FC = () => {
  const initial = React.useMemo(() => parseParams(), []);
  const [scenario, setScenario] = React.useState<Scenario>(initial.scenario);
  const [reducedMotion] = React.useState(initial.reduced);
  const [panel, setPanel] = React.useState<HallPanel | null>(initial.panel);
  const [openRoomId, setOpenRoomId] = React.useState<string | null>(null);
  const [tableSearch, setTableSearch] = React.useState('');
  const [visibility, setVisibility] = React.useState<'public' | 'private'>('public');

  const tables = React.useMemo<HallTable[]>(() => {
    if (scenario === 'empty') return [];
    const q = tableSearch.trim().toLowerCase();
    return FIXTURE_TABLES.map((t) => ({
      ...t,
      seats: scenario === 'stale' ? null : t.seats,
      matches:
        !q ||
        t.title.toLowerCase().includes(q) ||
        (t.topic?.toLowerCase().includes(q) ?? false) ||
        t.hostName.toLowerCase().includes(q),
    }));
  }, [scenario, tableSearch]);

  const roomsStatus: Loaded =
    scenario === 'loading' ? 'loading' : scenario === 'error' ? 'error' : 'ready';

  const preview = React.useMemo(() => buildPreview(tables, openRoomId), [tables, openRoomId]);

  const [mounted, setMounted] = React.useState(true);

  React.useEffect(() => {
    (window as unknown as Record<string, unknown>).__hallStageFixture = {
      setScenario,
      setPanel,
      setOpenRoomId,
      setMounted,
    };
    return () => {
      delete (window as unknown as Record<string, unknown>).__hallStageFixture;
    };
  }, []);

  return (
    <div className="h-dvh w-full overflow-hidden bg-surface">
      {mounted && <HallStage
        tables={tables}
        friends={{
          status: scenario === 'missing' ? 'missing' : 'ready',
          list:
            scenario === 'missing'
              ? []
              : [
                  {
                    userId: '33333333-3333-4333-8333-333333333333',
                    displayName: 'Minh',
                    canDiscoverTable: true,
                    table: {
                      roomId: FIXTURE_TABLES[0].roomId,
                      title: FIXTURE_TABLES[0].title,
                    },
                  },
                ] as unknown as HallStagePropsFriendsList,
        }}
        prefs={{
          status: scenario === 'missing' ? 'missing' : 'ready',
          visibility,
          look: FIXTURE_LOOK,
        }}
        preview={preview}
        entry={{ status: 'idle' }}
        roomsStatus={roomsStatus}
        online={scenario !== 'offline'}
        paused={false}
        reducedMotion={reducedMotion}
        selfName="An"
        tableSearch={tableSearch}
        onTableSearch={setTableSearch}
        onClearFilters={() => setTableSearch('')}
        openRoomId={openRoomId}
        onOpenRoom={(roomId) => {
          setOpenRoomId(roomId);
          if (roomId) setPanel('preview');
        }}
        onOpenRoomPage={() => {}}
        startRoomId={null}
        entryNote={null}
        panel={panel}
        onPanel={(next) => {
          setPanel(next);
          if (next === null) setOpenRoomId(null);
        }}
        slots={{
          quickStudy: (
            <Button type="button" variant="secondary">
              Quick study
            </Button>
          ),
          studyPlan: (
            <Button type="button" variant="secondary" onClick={() => setPanel('plan')}>
              My study plan
            </Button>
          ),
          filters: null,
          trending: null,
          pager: null,
          notifications: (
            <Button type="button" variant="secondary" size="icon" aria-label="Notifications">
              <Bell className="size-4" aria-hidden="true" />
            </Button>
          ),
          rejoin: null,
        }}
        nav={[
          { id: 'dashboard', label: 'Dashboard' },
          { id: 'explore', label: 'Explore' },
          { id: 'profile', label: 'Profile' },
        ]}
        onNavigate={() => {}}
        onListView={() => {}}
        onSit={() => {}}
        onWatch={() => {}}
        onOpenProfile={() => {}}
        onFriendsWanted={() => {}}
        onVisibility={async (next) => {
          setVisibility(next);
        }}
        onEditLook={() => {}}
        onRetry={() => setScenario('default')}
        onReady={() => {}}
        onUnsupported={() => {}}
      />}
    </div>
  );
};

type HallStagePropsFriendsList = React.ComponentProps<typeof HallStage>['friends']['list'];
