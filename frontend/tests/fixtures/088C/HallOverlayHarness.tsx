import * as React from 'react';
import {
  HallOverlay,
  applyAsyncError,
  applyAsyncResponse,
  buildTableUrlSearch,
  createInitialAsyncState,
  startAsyncRequest,
  type HallFriendItem,
  type HallPanel,
  type HallTableItem,
  type HallView,
  type HallVisibility,
} from '../../../src/features/hall-overlay';
import { HallBackdrop } from './HallBackdrop';
import {
  LONG_NAME_TABLES,
  SYNTHETIC_FRIENDS,
  SYNTHETIC_TABLES,
  resolveScenarioPreset,
  type FixtureScenario,
} from './sampleData';

function parseUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view');
  const panelParam = params.get('panel');
  const scenarioParam = params.get('scenario');
  const friendParam = params.get('friend');
  const clean = params.get('clean') === '1';
  const reduced = params.get('reduced') === '1';
  const q = params.get('q') ?? '';
  const subject = params.get('subject') ?? 'All';

  const view: HallView = viewParam === 'list' ? 'list' : 'hall';
  const panel: HallPanel | null =
    panelParam && ['preview', 'friends', 'nav', 'avatar', 'view', 'plan'].includes(panelParam)
      ? (panelParam as HallPanel)
      : null;
  const scenario: FixtureScenario = (scenarioParam as FixtureScenario) || 'default';
  const initialFriendId: string | null =
    friendParam === 'none'
      ? null
      : friendParam === 'minh'
        ? 'friend-minh'
        : clean
          ? null
          : 'friend-minh';

  return { view, panel, scenario, clean, reduced, q, subject, initialFriendId };
}

export const HallOverlayHarness: React.FC = () => {
  const initial = React.useMemo(() => parseUrlParams(), []);

  const [view, setView] = React.useState<HallView>(initial.view);
  const [activePanel, setActivePanel] = React.useState<HallPanel | null>(initial.panel);
  const [scenario, setScenario] = React.useState<FixtureScenario>(initial.scenario);
  const [reducedMotion, setReducedMotion] = React.useState(initial.reduced);
  const [minhVisible, setMinhVisible] = React.useState(true);
  const [myTableVisibility, setMyTableVisibility] = React.useState<HallVisibility>('public');
  const [selectedRoomId, setSelectedRoomId] = React.useState<string | null>('room-english-club');
  const [selectedFriendId, setSelectedFriendId] = React.useState<string | null>(
    initial.initialFriendId,
  );
  const [controlsOpen, setControlsOpen] = React.useState(false);
  const [tableQuery, setTableQuery] = React.useState(initial.q);
  const [subjectFilter, setSubjectFilter] = React.useState(initial.subject);
  const [friendQuery, setFriendQuery] = React.useState('');
  const [cameraYawDeg, setCameraYawDeg] = React.useState(0);
  const [hasWalked, setHasWalked] = React.useState(false);
  const [events, setEvents] = React.useState<string[]>([]);
  const [staleSearchResult, setStaleSearchResult] = React.useState<string | null>(null);

  const tables: readonly HallTableItem[] = React.useMemo(() => {
    if (scenario === 'empty') return [];
    if (scenario === 'long_names') return LONG_NAME_TABLES;
    return SYNTHETIC_TABLES;
  }, [scenario]);

  const friends: readonly HallFriendItem[] = React.useMemo(
    () =>
      SYNTHETIC_FRIENDS.map((f) =>
        f.userId === 'friend-minh' ? { ...f, canDiscoverTable: minhVisible } : f,
      ),
    [minhVisible],
  );

  const preset = React.useMemo(
    () => resolveScenarioPreset(scenario, selectedRoomId, tables),
    [scenario, selectedRoomId, tables],
  );

  const pushEvent = React.useCallback((entry: string) => {
    setEvents((prev) => [entry, ...prev].slice(0, 8));
  }, []);

  React.useEffect(() => {
    if (initial.clean) return;
    const nextSearch = buildTableUrlSearch({
      tableQuery,
      subject: subjectFilter,
      view,
    });
    const current = new URLSearchParams(window.location.search);
    const nextParams = new URLSearchParams(nextSearch);
    if (current.get('scenario')) nextParams.set('scenario', current.get('scenario')!);
    if (current.get('panel')) nextParams.set('panel', current.get('panel')!);
    if (current.get('reduced')) nextParams.set('reduced', current.get('reduced')!);
    const target = nextParams.toString();
    const url = target ? `${window.location.pathname}?${target}` : window.location.pathname;
    window.history.replaceState(null, '', url);
  }, [initial.clean, subjectFilter, tableQuery, view]);

  const runStaleSearchCheck = () => {
    let asyncState = createInitialAsyncState<readonly string[]>(['initial']);
    asyncState = startAsyncRequest(asyncState);
    const req1 = asyncState.latestRequestId;
    asyncState = startAsyncRequest(asyncState);
    const req2 = asyncState.latestRequestId;
    asyncState = applyAsyncResponse(asyncState, { requestId: req2, data: ['newest-match'] });
    asyncState = applyAsyncResponse(asyncState, { requestId: req1, data: ['stale-match'] });
    asyncState = applyAsyncError(asyncState, { requestId: req1, errorMessage: 'stale-error' });
    setStaleSearchResult(
      `Kept: ${asyncState.data.join(', ')} (error=${String(asyncState.errorMessage)})`,
    );
    pushEvent('staleSearchCheck: ignored req1 stale response & error');
  };

  return (
    <div className="relative min-h-dvh bg-surface text-fg">
      <HallOverlay
        view={view}
        sceneSlot={
          <HallBackdrop
            tables={tables}
            selectedRoomId={selectedRoomId}
            cameraYawDeg={cameraYawDeg}
            reducedMotion={reducedMotion}
            onSelect={(roomId) => {
              setSelectedRoomId(roomId);
              setHasWalked(true);
              pushEvent(`onSelect(${roomId})`);
            }}
          />
        }
        selectedRoomId={selectedRoomId}
        selectedFriendId={selectedFriendId}
        tables={tables}
        friends={friends}
        preview={preset.preview}
        actionState={preset.actionState}
        currentSession={preset.currentSession}
        tableDiscovery={preset.tableDiscovery}
        tableQuery={tableQuery}
        subjectFilter={subjectFilter}
        friendQuery={friendQuery}
        activePanel={activePanel}
        myTableVisibility={myTableVisibility}
        selfLabel="An"
        reducedMotion={reducedMotion}
        hasWalked={hasWalked}
        onSelect={(roomId) => {
          setSelectedRoomId(roomId);
          pushEvent(`onSelect(${String(roomId)})`);
        }}
        onPreview={(roomId) => {
          setSelectedRoomId(roomId);
          pushEvent(`onPreview(${roomId})`);
        }}
        onSit={(roomId) => pushEvent(`onSit(${roomId})`)}
        onWatch={(roomId) => pushEvent(`onWatch(${roomId})`)}
        onEditAvatar={() => pushEvent('onEditAvatar()')}
        onViewChange={(next) => {
          setView(next);
          pushEvent(`onViewChange(${next})`);
        }}
        onPanelChange={(open) => pushEvent(`onPanelChange(${String(open)})`)}
        onActivePanelChange={setActivePanel}
        onQuickStudy={() => pushEvent('onQuickStudy()')}
        onRecenter={() => {
          setCameraYawDeg(0);
          pushEvent('onRecenter()');
        }}
        onTurnCamera={(dir) => {
          setCameraYawDeg((prev) => prev + (dir === 'left' ? -15 : 15));
          pushEvent(`onTurnCamera(${dir})`);
        }}
        onNavigate={(dest) => pushEvent(`onNavigate(${dest})`)}
        onOpenFriendProfile={(userId) => pushEvent(`onOpenFriendProfile(${userId})`)}
        onFindStudyBuddies={() => pushEvent('onFindStudyBuddies()')}
        onOtherTables={() => {
          setView('list');
          pushEvent('onOtherTables()');
        }}
        onRetryTables={() => {
          setScenario('default');
          pushEvent('onRetryTables()');
        }}
        onRetryFriends={() => pushEvent('onRetryFriends()')}
        onRetryPreview={(roomId) => {
          setScenario('default');
          pushEvent(`onRetryPreview(${String(roomId)})`);
        }}
        onLeaveCurrentTable={(roomId) => {
          setScenario('default');
          pushEvent(`onLeaveCurrentTable(${roomId})`);
        }}
        onMyTableVisibilityChange={(next) => {
          setMyTableVisibility(next);
          pushEvent(`onMyTableVisibilityChange(${next})`);
        }}
        onReducedMotionChange={(next) => {
          setReducedMotion(next);
          pushEvent(`onReducedMotionChange(${String(next)})`);
        }}
        onTableQueryChange={setTableQuery}
        onSubjectFilterChange={setSubjectFilter}
        onFriendQueryChange={setFriendQuery}
      />

      {!initial.clean && (
        <aside
          aria-label="Fixture controls"
          className="fixed bottom-24 left-4 z-40 lg:top-20 lg:bottom-auto"
        >
          {!controlsOpen ? (
            <button
              type="button"
              onClick={() => setControlsOpen(true)}
              className="min-h-11 rounded-2xl border border-line bg-surface-1 px-3 py-2 text-xs font-bold text-fg hover:bg-surface-2"
            >
              Fixture: {scenario}
            </button>
          ) : (
            <div className="max-w-xs rounded-2xl border border-line bg-surface-1 p-3 text-xs text-fg space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">088C Fixture</span>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Scenario preset"
                    value={scenario}
                    onChange={(e) => setScenario(e.target.value as FixtureScenario)}
                    className="rounded-lg border border-control bg-surface-2 px-2 py-1 text-xs text-fg"
                  >
                    <option value="default">default</option>
                    <option value="host_viewers">host_viewers</option>
                    <option value="member_viewers">member_viewers</option>
                    <option value="full">full</option>
                    <option value="last_seat">last_seat</option>
                    <option value="closed">closed</option>
                    <option value="denied">denied</option>
                    <option value="unavailable">unavailable</option>
                    <option value="in_progress">in_progress</option>
                    <option value="seated">seated</option>
                    <option value="long_names">long_names</option>
                    <option value="empty">empty</option>
                    <option value="pending">pending</option>
                    <option value="error">error</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setControlsOpen(false)}
                    className="rounded-lg border border-control bg-surface-2 px-2 py-1 text-xs text-fg"
                  >
                    Hide
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setMinhVisible((v) => !v)}
                  className="rounded-lg border border-control bg-surface-2 px-2 py-1 text-xs text-fg"
                >
                  {minhVisible ? 'Revoke Minh' : 'Show Minh'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedFriendId((prev) => (prev ? null : 'friend-minh'))
                  }
                  className="rounded-lg border border-control bg-surface-2 px-2 py-1 text-xs text-fg"
                >
                  {selectedFriendId ? 'Clear friend tag' : 'Select Minh'}
                </button>
                <button
                  type="button"
                  onClick={runStaleSearchCheck}
                  className="rounded-lg border border-control bg-surface-2 px-2 py-1 text-xs text-fg"
                >
                  Stale test
                </button>
              </div>
              {staleSearchResult && <p className="text-info">{staleSearchResult}</p>}
              {events.length > 0 && (
                <ul className="max-h-20 overflow-y-auto text-fg-muted space-y-1">
                  {events.map((ev, i) => (
                    <li key={i}>{ev}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </aside>
      )}
    </div>
  );
};
