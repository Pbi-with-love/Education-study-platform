import type { ReceiverEvidence } from './watch-browser.ts';

export interface MediaGrant {
  identity: string;
  grantId: string;
  tab: string;
  instance: string;
  session: string;
  role: 'seated' | 'watch' | 'inspection';
  accessRevision: number;
  epoch: number;
  cancelled?: boolean;
}

interface Permission {
  canSubscribe: boolean;
  canPublish: boolean;
  canPublishData: boolean;
}

interface Removal {
  action: 'kick' | 'ban' | 'preview lock';
  permissionBefore: Permission;
  receivedBytes: number;
  disconnect: string;
  presentAfter: boolean;
  registryAuthorizedAfter: boolean;
  controlBytesBefore: number;
  controlBytesAfter: number;
}

interface LifecycleEvidence {
  initial: Record<string, Permission>;
  afterGrant: Permission;
  control: ReceiverEvidence;
  rejected: Record<string, Permission>;
  subscriptionUpdates: string[];
  removals: Removal[];
}

export function canEnableMedia(_current: MediaGrant | undefined, _observed: MediaGrant): boolean {
  throw new Error('Current-grant validation is missing');
}

export async function runMediaLifecycle(): Promise<LifecycleEvidence> {
  throw new Error('Normal media lifecycle proof is missing');
}
