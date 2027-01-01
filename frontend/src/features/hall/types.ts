export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export type MoveDirection = 'up' | 'down' | 'left' | 'right';
export type MoveKey = MoveDirection | 'fast';

export type HallPhase = 'loading' | 'ready' | 'error' | 'context-lost' | 'unsupported';

export interface CameraViewPreset {
  eye: readonly [number, number, number];
  look: readonly [number, number, number];
  fov: number;
}

export interface HallSampleLayout {
  subject: string;
  tables: Record<string, string>;
}

export type HallBox = [number, number, number, number];
export type HallSolid = HallBox | Vec3;
export type HallSeatViews = Record<'desktop' | 'phone', HallBox[]>;

export interface HallLighting {
  sun: number;
  sunColor: Vec3;
  dir: Vec3;
  lmScale: number;
  amb: Vec3;
  garden: number;
  sat: number;
  glow: Vec3;
  exposure: number;
  sheen: number;
  sign: string;
  shadow: HallBox;
  target: Vec3;
}

export interface HallPlaces {
  lamps: Vec3[];
  sign: Array<[number, number, number, number]>;
  plants: Vec2[];
  props: Record<string, [number, number, number, number]>;
  tables: Record<string, Vec3>;
  rooms: HallBox[];
  solids: HallSolid[];
  tall: HallSolid[];
  floor: HallBox;
  spawn: Vec3;
  views: { hero: CameraViewPreset; hero_phone: CameraViewPreset };
  light: HallLighting;
  farAt: Record<string, number>;
  tinyAt?: Record<string, number>;
  seatViews?: Record<string, HallSeatViews>;
  crowd?: boolean;
  casts: string;
  signs: Record<string, Vec3>;
  signBoard: [number, number, number, number?, number?];
  seats: Record<string, Vec3[]>;
  grid: [number, number, number, number, number, number];
  v: number[];
}

export interface HallAvatarAppearance {
  skin: number;
  face: 'A' | 'B' | 'C';
  hair: string;
  hairColor?: string;
  top: string;
  topColor: string;
  bottom: string;
  bottomColor: string;
  body?: 'Slim' | 'Regular' | 'Broad';
  acc: string[];
  shoes?: string;
  packColor?: string;
  hatColor?: string;
  set?: string;
  cut?: number;
  way?: number;
  tips?: string;
}

export interface HallNavigation {
  free(x: number, y: number, radius?: number): boolean;
  step(pos: Vec2, dx: number, dy: number): Vec2;
  path(from: Vec2, to: Vec2): Vec2[];
  isCameraClear(x: number, y: number): boolean;
}

export interface MovementState {
  keys: Set<MoveKey>;
  stick: Vec2;
  yaw: number;
  pos: Vec2;
  heading: number;
  speed: number;
  moving: boolean;
  rim: boolean;
  route: Vec2[];
  hurry: boolean;
  dir: Vec2;
}

export interface MovementStepResult {
  pos: Vec2;
  deltaPos: Vec2;
  heading: number;
  speed: number;
  moving: boolean;
  startedMoving: boolean;
  stoppedMoving: boolean;
  arrived: boolean;
}

export interface CameraPose {
  pos: Vec3;
  look: Vec3;
  fov: number;
}

export interface HallDebugSnapshot {
  phase: HallPhase;
  pos: Vec2;
  yaw: number;
  speed: number;
  moving: boolean;
  activeRouteLength: number;
  frameCount: number;
  running: boolean;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  width: number;
  height: number;
  reducedMotion: boolean;
}

export interface HallSeatedPerson {
  anchorId: string;
  chair: number;
  look: HallAvatarAppearance | null;
}

/** A rectangle in stage pixels. */
export interface HallScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface HallProjectedAnchor {
  anchorId: string;
  x: number;
  y: number;
  visible: boolean;
  occluded: boolean;
  distance: number;
  /** Around the heads of the people seated at this table. */
  heads?: HallScreenBox;
}

export interface HallFrameProjection {
  anchors: Record<string, HallProjectedAnchor>;
  /** Around the learner's own avatar, head to feet. */
  self?: HallScreenBox;
  cameraMoved: boolean;
}

export interface HallSceneController {
  turn(dir: 'left' | 'right' | number): void;
  recenter(): void;
  setJoystick(x: number, y: number): void;
  clearInput(clearRoute?: boolean): void;
  pause(): void;
  resume(): void;
  setTables(tables: Record<string, string | null>): void;
  setAvatar(appearance: HallAvatarAppearance): void;
  setSeated(seated: readonly HallSeatedPerson[]): void;
  goToTable(anchorId: string): void;
  /** False: nothing to walk (already beside it, or no route). `done` reports arrival or cancel. */
  walkToTable?(anchorId: string, done: (arrived: boolean) => void): boolean;
  /** False: this chair cannot be animated. `done` is called once, when seated or cut short. */
  sitDown?(anchorId: string, chair: number, done: () => void): boolean;
  onFrame(cb: ((projection: HallFrameProjection) => void) | null): void;
  onTablePick(cb: ((anchorId: string) => void) | null): void;
  onNearestChange(cb: ((anchorId: string | null) => void) | null): void;
}

export interface HallRuntime {
  start(): void;
  pause(): void;
  resume(): void;
  dispose(): void;
  setKey(key: MoveKey, down: boolean): void;
  clearInput(clearRoute?: boolean): void;
  setJoystick(x: number, y: number): void;
  turn(deltaYaw: number): void;
  recenter(): void;
  walkToClientPoint(clientX: number, clientY: number): boolean;
  handleCanvasTap?(clientX: number, clientY: number): boolean;
  setTables?(tables: Record<string, string | null>): void;
  setAvatar?(appearance: HallAvatarAppearance): void;
  setSeated?(seated: readonly HallSeatedPerson[]): void;
  goToTable?(anchorId: string): void;
  walkToTable?(anchorId: string, done: (arrived: boolean) => void): boolean;
  sitDown?(anchorId: string, chair: number, done: () => void): boolean;
  onFrame?(cb: ((projection: HallFrameProjection) => void) | null): void;
  onTablePick?(cb: ((anchorId: string) => void) | null): void;
  onNearestChange?(cb: ((anchorId: string | null) => void) | null): void;
  setReducedMotion(reduced: boolean): void;
  getSnapshot(): HallDebugSnapshot;
  simulateContextLoss(): void;
  projectFloorPoint(x: number, y: number): { x: number; y: number; visible: boolean };
}

export interface CreateHallRuntimeOptions {
  canvas: HTMLCanvasElement;
  stage: HTMLElement;
  layout?: HallSampleLayout;
  avatar?: HallAvatarAppearance;
  assetBaseUrl?: string;
  reducedMotion?: boolean;
  signal?: AbortSignal;
  onPhaseChange: (phase: HallPhase, errorMessage?: string) => void;
  onSlowDevice?: () => void;
}

export interface HallRuntimeModule {
  createHallRuntime: (options: CreateHallRuntimeOptions) => Promise<HallRuntime>;
}

export interface HallSceneHandle {
  getSnapshot(): HallDebugSnapshot | null;
  simulateContextLoss(): void;
  projectFloorPoint(x: number, y: number): { x: number; y: number; visible: boolean };
}

export interface HallSceneProps {
  layout?: HallSampleLayout;
  avatar?: HallAvatarAppearance;
  assetBaseUrl?: string;
  reducedMotion?: boolean;
  hideControls?: boolean;
  className?: string;
  onExit2D?: () => void;
  onPhaseChange?: (phase: HallPhase, errorMessage?: string) => void;
  onDebugHandle?: (handle: HallSceneHandle | null) => void;
  onController?: (controller: HallSceneController | null) => void;
  onStageKeyAction?: (action: 'search' | 'preview') => void;
  onSlowDevice?: () => void;
  runtimeLoader?: () => Promise<HallRuntimeModule>;
}

export interface SceneLifecycleHooks {
  onStartLoop: () => void;
  onStopLoop: () => void;
  onClearInput: () => void;
  onResumeLoop?: () => void;
}

export interface SceneLifecycleState {
  token: number;
  ready: boolean;
  running: boolean;
  hidden: boolean;
  contextLost: boolean;
  disposed: boolean;
}

export interface SceneLifecycle {
  beginLoad(): number;
  isCurrent(token: number): boolean;
  markReady(token: number): boolean;
  setHidden(hidden: boolean): void;
  setContextLost(lost: boolean): void;
  startLoop(): boolean;
  stopLoop(): boolean;
  dispose(): void;
  getState(): SceneLifecycleState;
}
