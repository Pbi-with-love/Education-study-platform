export type AvatarFace = 'A' | 'B' | 'C';
export type AvatarBody = 'Slim' | 'Regular' | 'Broad';
export type AvatarPose = 'stand' | 'sit' | 'walk';

export interface AvatarAppearance {
  skin: number;
  face: AvatarFace;
  hair: string;
  top: string;
  topColor: string;
  bottom: string;
  bottomColor: string;
  acc: string[];
  body?: AvatarBody;
  hairColor?: string;
  tips?: string;
  shoes?: string;
  packColor?: string;
  hatColor?: string;
  set?: string;
  cut?: number;
  way?: number;
}

export interface AvatarStageController {
  applyAppearance(next: AvatarAppearance): Promise<boolean>;
  setPose(pose: AvatarPose): void;
  turnBy(radians: number): void;
  resetView(): void;
  dispose(): void;
}

export interface AvatarStageOptions {
  canvas: HTMLCanvasElement;
  assetBase: string;
  appearance: AvatarAppearance;
  pose: AvatarPose;
  reducedMotion: boolean;
  signal?: AbortSignal;
  onContextLost: () => void;
}

export type AvatarStageFactory = (options: AvatarStageOptions) => Promise<AvatarStageController>;

export interface AvatarEditorProps {
  value: AvatarAppearance;
  onSave: (next: AvatarAppearance) => Promise<AvatarAppearance>;
  onCancel: () => void;
  assetBase?: string;
  previewMode?: 'auto' | 'static';
  createStage?: AvatarStageFactory;
}

export type AppearanceChange =
  | { kind: 'set'; value: string | undefined }
  | { kind: 'way'; value: number }
  | { kind: 'cut'; value: number }
  | { kind: 'top'; value: string }
  | { kind: 'topColor'; value: string }
  | { kind: 'bottom'; value: string }
  | { kind: 'bottomColor'; value: string }
  | { kind: 'hair'; value: string }
  | { kind: 'hairColor'; value: string }
  | { kind: 'tips'; value: string | undefined }
  | { kind: 'skin'; value: number }
  | { kind: 'face'; value: AvatarFace }
  | { kind: 'body'; value: AvatarBody }
  | { kind: 'toggleAcc'; value: string }
  | { kind: 'shoes'; value: string }
  | { kind: 'packColor'; value: string }
  | { kind: 'hatColor'; value: string };

export interface DressPlan {
  parts: string[];
  swap: Record<string, string>;
  body: AvatarBody;
  hands: Record<string, string> | null;
  tips: [number, number, number] | null;
}
