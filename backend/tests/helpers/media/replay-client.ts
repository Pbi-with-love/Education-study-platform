import type { Page } from 'playwright';

const sfuUrl = 'http://127.0.0.1:7880';

export interface ReplayEvidence {
  admitted: boolean;
  room: string | null;
  refusal: string | null;
  disconnect: string | null;
  bytes: number;
  uncountedReceivers: number;
  subscriptions: number;
  screen: { bytes: number | null; frames: number | null; subscriptions: number };
  published: string[];
  publishAttempts: number;
}

interface AttemptOptions {
  jwt: string;
  requestedRoom?: string;
  explicitTracks?: { participantSid: string; trackSids: string[] };
  observeMs?: number;
  requireScreenEvidence?: boolean;
}

interface SdkInternals {
  engine: { token?: string; signalClient?: Signal; client?: Signal };
}
interface Signal { sendUpdateSubscription: (request: unknown) => Promise<void> }

// The SDK stores the credential the SFU sends after a permission change. Never log it.
export async function refreshedCredential(page: Page, original: string): Promise<string> {
  const handle = await page.waitForFunction((original) => {
    const { token } = (window.watchProofRoom as unknown as SdkInternals).engine;
    return token && token !== original ? token : null;
  }, original, { timeout: 10000 });
  const token = await handle.jsonValue();
  await handle.dispose();
  if (!token) throw new Error('SFU did not refresh the credential');
  return token;
}

export async function inboundPayload(page: Page) {
  return page.evaluate(async () => {
    const { receivers, inboundTrackIds, unattributedRtp } = await window.fixtureInbound.sample();
    const known = new Set(receivers.map(({ track }) => track.id));
    const measured = new Set(receivers.filter(({ history }) => history.bytes !== null).map(({ track }) => track));
    return {
      bytes: receivers.reduce((sum, { history }) => sum + (history.bytes ?? 0), 0),
      subscriptions: window.subscribedTracks.length,
      // Unexplained RTP, or a subscribed track without a byte counter, can never count as zero.
      uncounted: inboundTrackIds.filter((id) => !known.has(id)).length + Number(unattributedRtp)
        + window.subscribedTracks.filter((track) => !measured.has(track)).length,
    };
  });
}

export async function attemptEntry(page: Page, options: AttemptOptions): Promise<ReplayEvidence> {
  const url = options.requestedRoom ? `${sfuUrl}/?room=${encodeURIComponent(options.requestedRoom)}` : sfuUrl;
  const outcome = await page.evaluate(async ({ url, jwt, explicitTracks, observeMs, requireScreenEvidence }) => {
    const { RoomEvent, DisconnectReason, ConnectionError, ConnectionErrorReason } = window.LivekitClient;
    const room = window.watchProofRoom;
    let subscriptions = 0;
    let disconnect: string | null = null;
    room.on(RoomEvent.TrackSubscribed, () => { subscriptions += 1; });
    room.on(RoomEvent.Disconnected, (reason) => {
      disconnect = reason === undefined ? 'UNREPORTED' : DisconnectReason[reason];
    });
    let refusal: string | null = null;
    try {
      await room.connect(url, jwt, { maxRetries: 0 });
    } catch (error) {
      refusal = error instanceof ConnectionError
        ? `${ConnectionErrorReason[error.reason]} ${error.status ?? ''}`.trim() : 'UnknownError';
    }
    const published: string[] = [];
    let publishAttempts = 0;
    const enteredRoom = refusal === null ? room.name : null;
    if (refusal === null) {
      if (explicitTracks) {
        const { engine } = room as unknown as SdkInternals;
        await (engine.signalClient ?? engine.client)!.sendUpdateSubscription({
          trackSids: explicitTracks.trackSids, subscribe: true, participantTracks: [explicitTracks],
        });
      }
      for (const participant of room.remoteParticipants.values())
        for (const publication of participant.trackPublications.values())
          (publication as import('livekit-client').RemoteTrackPublication).setSubscribed(true);
      const timeout = () => new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('timeout')), 1500); });
      await Promise.all([
        ...(['microphone', 'camera', 'screen'] as const).map(async (source) => {
          publishAttempts += 1;
          try {
            await Promise.race([window.publishSyntheticProofMedia([source]), timeout()]);
            published.push(source);
          } catch { /* A refused publication is the expected outcome. */ }
        }),
        // The SDK reports no refusal for data, so an observer must confirm that nothing arrived.
        Promise.race([room.localParticipant.publishData(new Uint8Array([1]), { reliable: true }), timeout()])
          .catch(() => {}),
        new Promise((resolve) => { setTimeout(resolve, observeMs); }),
      ]);
    }
    let { screen } = await window.sampleWatchProof();
    const deadline = performance.now() + observeMs;
    // The observation window can end before the browser has enough A/V statistics to prove absence.
    while (requireScreenEvidence && refusal === null && screen.subscriptions === 0
      && (screen.bytes ?? 0) === 0 && (screen.frames ?? 0) === 0
      && (screen.bytes === null || screen.frames === null) && performance.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 50));
      ({ screen } = await window.sampleWatchProof());
    }
    const { bytes, frames, subscriptions: screenSubscriptions } = screen;
    return {
      admitted: refusal === null, room: enteredRoom, refusal, disconnect, subscriptions,
      screen: { bytes, frames, subscriptions: screenSubscriptions }, published, publishAttempts,
    };
  }, {
    url, jwt: options.jwt, explicitTracks: options.explicitTracks, observeMs: options.observeMs ?? 2000,
    requireScreenEvidence: options.requireScreenEvidence,
  });
  const inbound = await inboundPayload(page);
  return { ...outcome, bytes: inbound.bytes, uncountedReceivers: inbound.uncounted };
}

declare global {
  interface Window { foreignMedia: { tracks: string[]; data: string[] } }
}

// Independent evidence of what a revoked or unauthorized caller managed to send.
export async function observeForeignMedia(page: Page) {
  await page.evaluate(() => {
    const { RoomEvent } = window.LivekitClient;
    window.foreignMedia = { tracks: [], data: [] };
    window.watchProofRoom.on(RoomEvent.TrackPublished, (_, participant) => {
      window.foreignMedia.tracks.push(participant.identity);
    });
    window.watchProofRoom.on(RoomEvent.DataReceived, (_, participant) => {
      window.foreignMedia.data.push(participant?.identity ?? 'server');
    });
  });
}
