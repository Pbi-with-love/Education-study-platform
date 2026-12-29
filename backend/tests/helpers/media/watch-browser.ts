import type { RemoteTrack, RemoteTrackPublication, Room } from 'livekit-client';

interface SourceEvidence {
  bytes: number;
  frames: number;
  audioEnergy: number;
  colors: string[];
  subscriptions: number;
  permission: string;
}

export type ReceiverEvidence = Record<'microphone' | 'camera' | 'screen', SourceEvidence>;

declare global {
  interface Window {
    LivekitClient: typeof import('livekit-client');
    watchProofRoom: Room;
    sampleWatchProof: () => Promise<ReceiverEvidence>;
  }
}

// These functions run in an isolated browser context with the stock SDK UMD bundle.
export function setupWatchProofBrowser() {
  const { Room, RoomEvent, Track, setLogLevel } = window.LivekitClient;
  setLogLevel('silent');
  const room = new Room();
  window.watchProofRoom = room;
  const sources = {
    microphone: Track.Source.Microphone,
    camera: Track.Source.Camera,
    screen: Track.Source.ScreenShare,
  } as const;
  const keys = Object.keys(sources) as (keyof ReceiverEvidence)[];
  const empty = (): SourceEvidence => ({
    bytes: 0, frames: 0, audioEnergy: 0, colors: [], subscriptions: 0, permission: 'unobserved',
  });
  const evidence = { microphone: empty(), camera: empty(), screen: empty() };
  const tracks = new Map<RemoteTrack, keyof ReceiverEvidence>();

  room.on(RoomEvent.TrackSubscribed, (track, publication) => {
    const key = keys.find((candidate) => sources[candidate] === publication.source);
    if (!key) return;
    tracks.set(track, key);
    const observed = evidence[key];
    observed.subscriptions += 1;
    const element = track.attach();
    document.body.append(element);
    if (!(element instanceof HTMLVideoElement)) return;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const pixels = canvas.getContext('2d', { willReadFrequently: true })!;
    const sampleFrame = () => {
      pixels.drawImage(element, 0, 0, 1, 1);
      const [red, green, blue] = pixels.getImageData(0, 0, 1, 1).data;
      const color = [red, green, blue].map((channel) => Number(channel > 128)).join('');
      if (!observed.colors.includes(color)) observed.colors.push(color);
      element.requestVideoFrameCallback(sampleFrame);
    };
    element.requestVideoFrameCallback(sampleFrame);
  });

  window.sampleWatchProof = async () => {
    for (const key of keys) {
      const publisher = room.remoteParticipants.get('publisher');
      const publication = publisher?.getTrackPublication(sources[key]) as RemoteTrackPublication | undefined;
      if (publication) evidence[key].permission = publication.permissionStatus;
    }
    for (const [track, key] of tracks) {
      const stats = await track.getRTCStatsReport();
      stats?.forEach((report) => {
        if (report.type !== 'inbound-rtp') return;
        const observed = evidence[key];
        observed.bytes = Math.max(observed.bytes, report.bytesReceived ?? 0);
        observed.frames = Math.max(observed.frames, report.framesDecoded ?? 0);
        observed.audioEnergy = Math.max(observed.audioEnergy, report.totalAudioEnergy ?? 0);
      });
    }
    return evidence;
  };
}

export async function publishWatchProofMedia({ seated, watch }: { seated: string[]; watch: string[] }) {
  const { Track } = window.LivekitClient;
  const { localParticipant } = window.watchProofRoom;
  localParticipant.setTrackSubscriptionPermissions(false, []);

  const audio = new AudioContext();
  await audio.resume();
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  const output = audio.createMediaStreamDestination();
  oscillator.connect(gain).connect(output);
  oscillator.start();

  const video = (colors: string[]) => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 120;
    const pixels = canvas.getContext('2d')!;
    let frame = 0;
    const draw = () => {
      pixels.fillStyle = colors[frame++ % colors.length];
      pixels.fillRect(0, 0, canvas.width, canvas.height);
    };
    draw();
    window.setInterval(draw, 120);
    return canvas.captureStream(12).getVideoTracks()[0];
  };

  window.setInterval(() => {
    const nextFrequency = oscillator.frequency.value === 440 ? 660 : 440;
    oscillator.frequency.setValueAtTime(nextFrequency, audio.currentTime);
    gain.gain.setValueAtTime(nextFrequency === 440 ? 0.1 : 0.25, audio.currentTime);
  }, 120);

  const mic = await localParticipant.publishTrack(output.stream.getAudioTracks()[0], {
    source: Track.Source.Microphone,
  });
  const camera = await localParticipant.publishTrack(video(['#ff0000', '#00ff00']), {
    source: Track.Source.Camera, simulcast: false,
  });
  await localParticipant.publishTrack(video(['#0000ff', '#ffff00']), {
    source: Track.Source.ScreenShare, simulcast: false,
  });

  localParticipant.setTrackSubscriptionPermissions(false, [
    ...seated.map((participantIdentity) => ({ participantIdentity, allowAll: true })),
    ...watch.map((participantIdentity) => ({ participantIdentity, allowedTrackSids: [mic.trackSid, camera.trackSid] })),
  ]);
}
