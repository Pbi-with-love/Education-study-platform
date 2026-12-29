interface SourceEvidence {
  bytes: number;
  frames: number;
  audioEnergy: number;
  colors: string[];
  subscriptions: number;
  permission: string;
}

export type ReceiverEvidence = Record<'microphone' | 'camera' | 'screen', SourceEvidence>;

export async function runWatchProof(): Promise<{ seated: ReceiverEvidence; watch: ReceiverEvidence }> {
  throw new Error('Configured Watch media proof is missing');
}
