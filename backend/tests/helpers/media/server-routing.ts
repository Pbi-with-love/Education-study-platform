import type { ReceiverEvidence } from './watch-browser.ts';

interface Pair {
  seated: ReceiverEvidence;
  watch: ReceiverEvidence;
}

interface SelectedRouting {
  topology: 'single' | 'split';
  cameraMicSources: string[];
  seatedScreenSources: string[];
  initial: Pair;
  lateWatch: ReceiverEvidence;
  screenStopped: boolean;
  stoppedWatch: ReceiverEvidence;
  restarted: Pair;
  restartedLateWatch: ReceiverEvidence;
  reconnectedWatch: ReceiverEvidence;
}

export async function runServerRoutingProof(): Promise<{ singleRoom: Pair; selected: SelectedRouting }> {
  throw new Error('Normal server routing proof is missing');
}
