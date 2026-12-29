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

export function expireSourceSlots(_state: SourceSlots, _nowMs: number): SourceSlots {
  throw new Error('Source reservation expiry is missing');
}

export function applySourceCommand(_state: SourceSlots, _command: SourceCommand): SourceSlotResult {
  throw new Error('Source slot transitions are missing');
}
