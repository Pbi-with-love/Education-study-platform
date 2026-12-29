export interface InboundSample {
  id: string;
  bytes?: number;
  frames?: number;
  energy?: number;
}

export function createInboundLedger() {
  return {
    sample(_receiver: string, _kind: 'audio' | 'video', _reports: InboundSample[]): void {
      throw new Error('Independent inbound telemetry is missing');
    },
    read(_receiver: string): { bytes: number | null; frames: number | null; energy: number | null } {
      throw new Error('Independent inbound telemetry is missing');
    },
  };
}
