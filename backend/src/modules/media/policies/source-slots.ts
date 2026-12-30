export type Source = 'microphone' | 'camera' | 'screen_share';
type HeldStatus = 'pending' | 'active' | 'revoking';

export interface SourceReservation {
  readonly holderId: string;
  readonly grantId: string;
  readonly source: Source;
  readonly status: HeldStatus;
  readonly revision: number;
  readonly startByMs: number;
}

export interface SourceSlots {
  readonly sessionId: string;
  readonly epoch: number;
  readonly revision: number;
  readonly reservations: readonly SourceReservation[];
}

interface SourceActor {
  sessionId: string;
  epoch: number;
  holderId: string;
  grantId: string;
  role: 'seated' | 'watch';
  source: Source;
  nowMs: number;
}

export type SourceCommand = SourceActor & (
  | { action: 'reserve' }
  | { action: 'stop' | 'cancel' | 'confirmStarted' | 'confirmRemoved'; revision: number }
);

export interface SourceSlotResult {
  state: SourceSlots;
  decision:
    | { status: HeldStatus | 'stopped'; revision: number }
    | { status: 'ignored' }
    | { status: 'rejected'; code: 'READ_ONLY' | 'SOURCE_FULL' };
}

const startWindowMs = 15_000;
const capacity: Readonly<Record<Source, number>> = {
  microphone: Infinity,
  camera: 4,
  screen_share: 1,
};

export function expireSourceSlots(state: SourceSlots, nowMs: number): SourceSlots {
  let revision = state.revision;
  const reservations = state.reservations.map((slot): SourceReservation => {
    if (slot.status !== 'pending' || nowMs < slot.startByMs) return slot;
    return { ...slot, status: 'revoking', revision: ++revision };
  });
  return revision === state.revision ? state : { ...state, revision, reservations };
}

export function applySourceCommand(state: SourceSlots, command: SourceCommand): SourceSlotResult {
  if (command.role !== 'seated') return { state, decision: { status: 'rejected', code: 'READ_ONLY' } };
  if (command.sessionId !== state.sessionId || command.epoch !== state.epoch) {
    return { state, decision: { status: 'ignored' } };
  }

  const index = state.reservations.findIndex((slot) => slot.holderId === command.holderId && slot.source === command.source);
  const existing = index === -1 ? undefined : state.reservations[index];
  if ((existing && existing.grantId !== command.grantId)
    || (command.action !== 'reserve' && existing?.revision !== command.revision)) {
    return { state, decision: { status: 'ignored' } };
  }

  // A decision may carry expiry transitions independently of the requested action.
  const current = expireSourceSlots(state, command.nowMs);
  const slot = index === -1 ? undefined : current.reservations[index];
  const revision = current.revision + 1;
  if (command.action === 'reserve') {
    if (slot) return { state: current, decision: { status: slot.status, revision: slot.revision } };
    const holders = new Set(current.reservations
      .filter((reservation) => reservation.source === command.source)
      .map((reservation) => reservation.holderId));
    if (holders.size >= capacity[command.source]) {
      return { state: current, decision: { status: 'rejected', code: 'SOURCE_FULL' } };
    }
    const pending: SourceReservation = {
      holderId: command.holderId,
      grantId: command.grantId,
      source: command.source,
      status: 'pending',
      revision,
      startByMs: command.nowMs + startWindowMs,
    };
    return {
      state: { ...current, revision, reservations: [...current.reservations, pending] },
      decision: { status: 'pending', revision },
    };
  }

  if (!slot || slot.revision !== command.revision) return { state: current, decision: { status: 'ignored' } };
  if (command.action === 'confirmRemoved') {
    if (slot.status !== 'revoking') return { state: current, decision: { status: 'ignored' } };
    return {
      state: { ...current, revision, reservations: current.reservations.filter((_, n) => n !== index) },
      decision: { status: 'stopped', revision },
    };
  }

  if (command.action === 'confirmStarted' && slot.status !== 'pending') {
    return { state: current, decision: { status: 'ignored' } };
  }
  if (slot.status === 'revoking') {
    return { state: current, decision: { status: 'revoking', revision: slot.revision } };
  }
  const status = command.action === 'confirmStarted' ? 'active' : 'revoking';
  const reservations = current.reservations.map<SourceReservation>((reservation, n) =>
    n === index ? { ...slot, status, revision } : reservation);
  return { state: { ...current, revision, reservations }, decision: { status, revision } };
}
