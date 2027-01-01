import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AvatarAppearance, HallPreferences, HallScope, HallStamp } from '@nexus/contracts';
import {
  getHallFriends,
  getHallPreferences,
  getHallSeating,
  HALL_MAP_VERSION,
  updateHallAppearance,
  updateHallVisibility,
} from '../../../services/hallService';
import { getRoomPreview } from '../../../services/roomService';
import { DEFAULT_APPEARANCE, type AvatarAppearance as EditorLook } from '../../hall-avatar';
import type { HallPreviewState } from '../../hall-overlay';
import { useLiveConnection } from '../../live';
import {
  buildHallTables,
  buildSeatingRoomIds,
  isHttp404,
  mapPreviewError,
  mapRoomPreview,
  stampTtlMs,
  toContractAppearance,
  type TableSeatingEntry,
} from './hallDataRules';
import type { HallFriends, HallPrefs, UseHallData } from './types';

const DEFAULT_CONTRACT_APPEARANCE: AvatarAppearance = toContractAppearance(DEFAULT_APPEARANCE);

const INITIAL_FRIENDS: HallFriends = { status: 'idle', list: [] };
const INITIAL_PREFS: HallPrefs = {
  status: 'idle',
  visibility: null,
  look: DEFAULT_CONTRACT_APPEARANCE,
};
const IDLE_PREVIEW: HallPreviewState = { status: 'idle', roomId: null, data: null };

export const useHallData: UseHallData = ({
  active,
  userId,
  openRoomId,
  friendsWanted,
  results,
  firstPage,
}) => {
  const connection = useLiveConnection();

  const [seatingMap, setSeatingMap] = useState<Map<string, TableSeatingEntry> | null>(null);
  const unsupportedMap = useRef(false);
  const [listOnly, setListOnly] = useState(false);
  const [seatingMissing, setSeatingMissing] = useState(false);
  const [friends, setFriends] = useState<HallFriends>(INITIAL_FRIENDS);
  const [prefs, setPrefs] = useState<HallPrefs>(INITIAL_PREFS);
  const [preview, setPreview] = useState<HallPreviewState>(IDLE_PREVIEW);

  const activeRef = useRef(active);
  activeRef.current = active;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const openRoomIdRef = useRef(openRoomId);
  openRoomIdRef.current = openRoomId;
  const friendsWantedRef = useRef(friendsWanted);
  friendsWantedRef.current = friendsWanted;

  const seatingRoomIds = useMemo(
    () => buildSeatingRoomIds(results, firstPage, openRoomId),
    [results, firstPage, openRoomId],
  );
  const seatingRoomIdsKey = seatingRoomIds.join(',');
  const seatingRoomIdsRef = useRef(seatingRoomIds);
  seatingRoomIdsRef.current = seatingRoomIds;

  // True only after hall:sync was acknowledged on the current connection: no protected read before that.
  const syncedRef = useRef(false);
  const sentFriendsRef = useRef(false);
  const epochRef = useRef<string | null>(null);
  const resyncedEpochRef = useRef<string | null>(null);
  const watermarkRef = useRef<Record<HallScope, number>>({ tables: 0, friends: 0, preferences: 0 });
  // A bumped generation makes every answer already under way void.
  const genRef = useRef<Record<HallScope | 'preview' | 'sync', number>>({
    tables: 0,
    friends: 0,
    preferences: 0,
    preview: 0,
    sync: 0,
  });
  const visibilityRevRef = useRef(0);
  const lookRevRef = useRef(0);
  const timersRef = useRef<Partial<Record<HallScope, ReturnType<typeof setTimeout>>>>({});
  const abortsRef = useRef<Partial<Record<HallScope, AbortController>>>({});

  const fetchTablesRef = useRef<() => Promise<void>>(async () => {});
  const fetchFriendsRef = useRef<() => Promise<void>>(async () => {});
  const fetchPrefsRef = useRef<() => Promise<void>>(async () => {});
  const syncAndFetchRef = useRef<(friendsOnly?: boolean) => Promise<void>>(async () => {});

  const startTimer = useCallback((scope: HallScope, ms: number, run: () => void) => {
    clearTimeout(timersRef.current[scope]);
    timersRef.current[scope] = setTimeout(run, ms);
  }, []);

  // Voids reads under way for a scope and its expiry timer.
  const voidScope = useCallback((scope: HallScope) => {
    clearTimeout(timersRef.current[scope]);
    abortsRef.current[scope]?.abort();
    genRef.current[scope] += 1;
  }, []);

  const clearProtectedScope = useCallback(
    (scope: HallScope) => {
      voidScope(scope);
      if (scope === 'tables') {
        setSeatingMap(
          (prev) =>
            prev && new Map([...prev].map(([k, v]) => [k, { anchorId: v.anchorId, seats: null }])),
        );
      } else if (scope === 'friends') {
        setFriends((prev) => ({ ...prev, list: prev.list.map((f) => ({ ...f, table: null })) }));
      } else {
        setPrefs((prev) => (prev.status === 'ready' ? { ...prev, status: 'loading' } : prev));
      }
    },
    [voidScope],
  );

  const clearAllProtected = useCallback(() => {
    clearProtectedScope('tables');
    clearProtectedScope('friends');
    clearProtectedScope('preferences');
  }, [clearProtectedScope]);

  const revalidateTables = useCallback(() => {
    void (syncedRef.current ? fetchTablesRef.current() : syncAndFetchRef.current());
  }, []);

  const failScope = useCallback(
    (scope: HallScope, status: 'error' | 'missing') => {
      clearProtectedScope(scope);
      if (scope === 'tables') {
        // Tables have no error state to retry from, so read again at the freshness boundary.
        if (status === 'error') startTimer('tables', 30_000, revalidateTables);
        else {
          setSeatingMissing(true);
          setSeatingMap(null);
        }
      } else if (scope === 'friends') {
        setFriends({ status, list: [] });
      } else {
        setPrefs({ status, visibility: null, look: DEFAULT_CONTRACT_APPEARANCE });
      }
    },
    [clearProtectedScope, revalidateTables, startTimer],
  );

  // How long the answer may still be shown, counted from the request. 0: do not show it.
  const freshMs = useCallback((scope: HallScope, stamp: HallStamp, startedAt: number): number => {
    if (epochRef.current !== null && stamp.epoch !== epochRef.current) {
      // Once per unseen epoch, so servers that disagree cannot make a loop.
      if (resyncedEpochRef.current !== stamp.epoch) {
        resyncedEpochRef.current = stamp.epoch;
        syncedRef.current = false;
        void syncAndFetchRef.current();
      }
      return 0;
    }
    if (stamp.revision < watermarkRef.current[scope]) return 0;
    return Math.max(0, stampTtlMs(stamp) - (Date.now() - startedAt));
  }, []);

  const scheduleExpiry = useCallback(
    (scope: HallScope, ms: number) => {
      startTimer(scope, ms, () => {
        clearProtectedScope(scope);
        if (scope === 'tables') void fetchTablesRef.current();
        else if (scope === 'preferences') void fetchPrefsRef.current();
        else if (friendsWantedRef.current) void fetchFriendsRef.current();
      });
    },
    [clearProtectedScope, startTimer],
  );

  // One protected read: drops superseded answers, hides the scope when the answer cannot be used.
  const readScope = useCallback(
    async <T extends { stamp: HallStamp }>(
      scope: HallScope,
      request: (signal: AbortSignal) => Promise<T>,
      apply: (res: T) => void,
    ) => {
      if (!syncedRef.current || !connection.isConnected()) return;
      // Not voidScope: the expiry timer keeps running, so shown names still lapse if this read hangs.
      abortsRef.current[scope]?.abort();
      const controller = new AbortController();
      abortsRef.current[scope] = controller;
      const myGen = ++genRef.current[scope];
      const startedAt = Date.now();
      try {
        const res = await request(controller.signal);
        if (myGen !== genRef.current[scope]) return;
        const ms = freshMs(scope, res.stamp, startedAt);
        if (ms === 0) {
          failScope(scope, 'error');
          return;
        }
        epochRef.current = res.stamp.epoch;
        watermarkRef.current[scope] = res.stamp.revision;
        apply(res);
        scheduleExpiry(scope, ms);
      } catch (err) {
        if (myGen !== genRef.current[scope]) return;
        failScope(scope, isHttp404(err) ? 'missing' : 'error');
      }
    },
    [connection, failScope, freshMs, scheduleExpiry],
  );

  const showPreferences = useCallback((res: HallPreferences) => {
    visibilityRevRef.current = res.visibility.revision;
    lookRevRef.current = res.look.revision;
    setPrefs({ status: 'ready', visibility: res.visibility.value, visibilityRevision: res.visibility.revision, look: res.look.appearance });
  }, []);

  const fetchTables = useCallback(async () => {
    const ids = seatingRoomIdsRef.current;
    if (unsupportedMap.current || ids.length === 0) return;
    await readScope(
      'tables',
      (signal) => getHallSeating(ids, signal),
      (res) => {
        if (res.mapVersion !== HALL_MAP_VERSION) {
          unsupportedMap.current = true;
          setListOnly(true);
          setSeatingMap(null);
          return;
        }
        setSeatingMissing(false);
        setSeatingMap(
          new Map(
            res.tables.map((table) => [
              table.roomId.toLowerCase(),
              {
                anchorId: table.anchorId,
                seats: table.seats.map((s) => ({ seatId: s.seatId, name: s.displayName })),
              },
            ]),
          ),
        );
      },
    );
  }, [readScope]);

  const fetchFriends = useCallback(async () => {
    if (!friendsWantedRef.current) return;
    if (syncedRef.current) setFriends((prev) => ({ ...prev, status: 'loading' }));
    await readScope('friends', getHallFriends, (res) =>
      setFriends({ status: 'ready', list: res.friends }),
    );
  }, [readScope]);

  const fetchPrefs = useCallback(async () => {
    if (syncedRef.current) setPrefs((prev) => ({ ...prev, status: 'loading' }));
    await readScope('preferences', getHallPreferences, showPreferences);
  }, [readScope, showPreferences]);

  const fetchPreview = useCallback(async (roomId: string | null) => {
    const myGen = ++genRef.current.preview;
    if (!activeRef.current || !roomId) {
      setPreview(IDLE_PREVIEW);
      return;
    }
    setPreview({ status: 'loading', roomId, data: null });
    try {
      const res = await getRoomPreview(roomId);
      if (myGen === genRef.current.preview) setPreview(mapRoomPreview(roomId, res));
    } catch (err) {
      if (myGen === genRef.current.preview) setPreview(mapPreviewError(roomId, err));
    }
  }, []);

  // hall:sync failed: show nothing protected, and tell an older backend (404) from a fault.
  const syncFailed = useCallback(
    async (mySync: number) => {
      syncedRef.current = false;
      sentFriendsRef.current = false;
      clearAllProtected();
      let status: 'error' | 'missing' = 'error';
      try {
        await getHallPreferences();
      } catch (err) {
        if (isHttp404(err)) status = 'missing';
      }
      if (mySync !== genRef.current.sync) return;
      failScope('tables', status);
      failScope('preferences', status);
      if (friendsWantedRef.current) failScope('friends', status);
    },
    [clearAllProtected, failScope],
  );

  const syncAndFetch = useCallback(
    async (friendsOnly = false) => {
      if (!activeRef.current || !userIdRef.current || !connection.isConnected()) return;
      const mySync = ++genRef.current.sync;
      sentFriendsRef.current = friendsWantedRef.current;
      const scopes: HallScope[] = sentFriendsRef.current
        ? ['tables', 'friends', 'preferences']
        : ['tables', 'preferences'];

      let result;
      try {
        result = await connection.syncHall(scopes);
      } catch {
        if (mySync === genRef.current.sync) await syncFailed(mySync);
        return;
      }
      if (mySync !== genRef.current.sync) return;

      const newEpoch = epochRef.current !== null && result.epoch !== epochRef.current;
      if (newEpoch) {
        clearAllProtected();
        watermarkRef.current = { ...result.revisions };
      } else {
        for (const scope of ['tables', 'friends', 'preferences'] as const) {
          watermarkRef.current[scope] = Math.max(watermarkRef.current[scope], result.revisions[scope]);
        }
      }
      epochRef.current = result.epoch;
      syncedRef.current = true;

      if (!friendsOnly || newEpoch) {
        void fetchTables();
        void fetchPrefs();
        if (openRoomIdRef.current) void fetchPreview(openRoomIdRef.current);
      }
      void fetchFriends();
    },
    [clearAllProtected, connection, fetchFriends, fetchPrefs, fetchPreview, fetchTables, syncFailed],
  );

  fetchTablesRef.current = fetchTables;
  fetchFriendsRef.current = fetchFriends;
  fetchPrefsRef.current = fetchPrefs;
  syncAndFetchRef.current = syncAndFetch;

  // With no connection nothing can be read: say so instead of showing an empty list.
  const showFriendsUnreachable = useCallback(() => {
    setFriends((prev) => ({ ...prev, status: 'error' }));
  }, []);

  // Main lifecycle: register listeners BEFORE sending hall:sync.
  useEffect(() => {
    if (!active || !userId) return;

    const offInvalidate = connection.on('hall:invalidate', (payload) => {
      if (epochRef.current !== null && payload.epoch !== epochRef.current) {
        epochRef.current = payload.epoch;
        watermarkRef.current = { tables: 0, friends: 0, preferences: 0 };
        watermarkRef.current[payload.scope] = payload.revision;
        syncedRef.current = false;
        clearAllProtected();
        void syncAndFetch();
        return;
      }
      epochRef.current = payload.epoch;
      if (payload.revision <= watermarkRef.current[payload.scope]) return;

      watermarkRef.current[payload.scope] = payload.revision;
      clearProtectedScope(payload.scope);
      if (payload.scope === 'tables') {
        void fetchTables();
        if (openRoomIdRef.current) void fetchPreview(openRoomIdRef.current);
      } else if (payload.scope === 'friends') {
        void fetchFriends();
      } else {
        void fetchPrefs();
      }
    });

    const offConnection = connection.onConnectionChange((isConnected) => {
      if (isConnected) {
        void syncAndFetch();
        return;
      }
      syncedRef.current = false;
      sentFriendsRef.current = false;
      genRef.current.sync += 1;
      clearAllProtected();
      if (friendsWantedRef.current) showFriendsUnreachable();
    });

    void syncAndFetch();

    // Leaving the hall or changing account keeps nothing.
    return () => {
      offInvalidate();
      offConnection();
      // Best effort: stops invalidations to a tab that no longer has a hall.
      void connection.syncHall([]).catch(() => {});
      syncedRef.current = false;
      sentFriendsRef.current = false;
      epochRef.current = null;
      resyncedEpochRef.current = null;
      watermarkRef.current = { tables: 0, friends: 0, preferences: 0 };
      visibilityRevRef.current = 0;
      lookRevRef.current = 0;
      genRef.current.sync += 1;
      genRef.current.preview += 1;
      voidScope('tables');
      voidScope('friends');
      voidScope('preferences');
      setSeatingMap(null);
      setSeatingMissing(false);
      unsupportedMap.current = false;
      setListOnly(false);
      setFriends(INITIAL_FRIENDS);
      setPrefs(INITIAL_PREFS);
      setPreview(IDLE_PREVIEW);
    };
  }, [
    active,
    clearAllProtected,
    clearProtectedScope,
    connection,
    fetchFriends,
    fetchPrefs,
    fetchPreview,
    fetchTables,
    showFriendsUnreachable,
    syncAndFetch,
    userId,
    voidScope,
  ]);

  useEffect(() => {
    void fetchTables();
  }, [fetchTables, seatingRoomIdsKey]);

  // Friends wanted: read them, subscribing first if the last hall:sync left them out.
  useEffect(() => {
    if (!active || !userId || !friendsWanted) return;
    if (!connection.isConnected()) showFriendsUnreachable(); // reconnecting reads them
    else if (sentFriendsRef.current) void fetchFriends();
    else void syncAndFetch(syncedRef.current);
  }, [active, connection, fetchFriends, friendsWanted, showFriendsUnreachable, syncAndFetch, userId]);

  useEffect(() => {
    if (!active || !userId) return;
    void fetchPreview(openRoomId);
  }, [active, fetchPreview, openRoomId, userId]);

  const retry = useCallback(() => {
    if (!activeRef.current) return;
    if (!syncedRef.current && connection.isConnected()) {
      void syncAndFetch();
      return;
    }
    void fetchTables();
    void fetchPrefs();
    void fetchFriends();
    if (openRoomIdRef.current) void fetchPreview(openRoomIdRef.current);
  }, [connection, fetchFriends, fetchPrefs, fetchPreview, fetchTables, syncAndFetch]);

  const save = useCallback(
    async (write: () => Promise<HallPreferences>): Promise<HallPreferences> => {
      const myUserId = userIdRef.current;
      const startedAt = Date.now();
      try {
        const res = await write();
        if (syncedRef.current && userIdRef.current === myUserId) {
          const ms = freshMs('preferences', res.stamp, startedAt);
          if (ms > 0) {
            voidScope('preferences'); // an older read still under way must not overwrite this
            watermarkRef.current.preferences = res.stamp.revision;
            showPreferences(res);
            scheduleExpiry('preferences', ms);
          }
        }
        return res;
      } catch (err) {
        await fetchPrefs();
        throw err;
      }
    },
    [fetchPrefs, freshMs, scheduleExpiry, showPreferences, voidScope],
  );

  const saveVisibility = useCallback(
    async (next: 'public' | 'private', expectedRevision = visibilityRevRef.current): Promise<void> => {
      await save(() =>
        updateHallVisibility({ value: next, expectedRevision }),
      );
    },
    [save],
  );

  const saveLook = useCallback(
    async (next: EditorLook): Promise<AvatarAppearance> => {
      const res = await save(async () =>
        updateHallAppearance({
          catalogVersion: 1,
          expectedRevision: lookRevRef.current,
          appearance: toContractAppearance(next),
        }),
      );
      return res.look.appearance;
    },
    [save],
  );

  const tables = useMemo(
    () => buildHallTables(results, firstPage, seatingMap, seatingMissing),
    [results, firstPage, seatingMap, seatingMissing],
  );

  return {
    listOnly,
    tables,
    friends,
    prefs,
    preview,
    retry,
    saveLook,
    saveVisibility,
  };
};
