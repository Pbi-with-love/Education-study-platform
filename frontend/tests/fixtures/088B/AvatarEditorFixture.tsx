import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../../src/components/ui/button';
import {
  AvatarEditor,
  DEFAULT_APPEARANCE,
  type AvatarAppearance,
} from '../../../src/features/hall-avatar';
import { AvatarStaticPreview } from '../../../src/features/hall-avatar/AvatarStaticPreview';
import { cloneAppearance } from '../../../src/features/hall-avatar/rules';
import { WARDROBE } from '../../../src/features/hall-avatar/wardrobe';

type SaveMode = 'ok' | 'fail' | 'slow';
type PreviewMode = 'auto' | 'static';

const PRESETS: Record<string, AvatarAppearance> = {
  base: DEFAULT_APPEARANCE,
  aodai: {
    ...DEFAULT_APPEARANCE,
    skin: 2,
    face: 'B',
    hair: 'Long',
    set: 'AoDai',
    way: 0,
    cut: 0,
    acc: ['Headphones', 'Backpack'],
    packColor: 'forest',
  },
  academy: {
    ...DEFAULT_APPEARANCE,
    skin: 1,
    face: 'B',
    hair: 'Bob',
    hairColor: 'hair_brown',
    body: 'Slim',
    set: 'Academy',
    cut: 1,
    way: 0,
    acc: ['Glasses'],
  },
  cat: {
    ...DEFAULT_APPEARANCE,
    skin: 4,
    face: 'A',
    hair: 'Bun',
    set: 'Cat',
    way: 0,
    cut: 0,
    acc: [],
  },
  gardener: {
    ...DEFAULT_APPEARANCE,
    skin: 5,
    face: 'B',
    hair: 'Afro',
    body: 'Broad',
    set: 'Gardener',
    way: 0,
    cut: 0,
    acc: ['Glasses'],
  },
};

function readInitialOptions(): {
  clean: boolean;
  initialOpen: boolean;
  saveMode: SaveMode;
  previewMode: PreviewMode;
  appearance: AvatarAppearance;
} {
  const params = new URLSearchParams(window.location.search);
  const presetKey = params.get('preset')?.toLowerCase() ?? 'base';
  const preset = PRESETS[presetKey] ?? DEFAULT_APPEARANCE;
  const saveParam = params.get('save');
  const saveMode: SaveMode =
    saveParam === 'fail' ? 'fail' : saveParam === 'slow' ? 'slow' : 'ok';
  const previewMode: PreviewMode = params.get('mode') === 'static' ? 'static' : 'auto';
  const clean = params.get('clean') === '1';
  const initialOpen = params.get('closed') !== '1';
  return {
    clean,
    initialOpen,
    saveMode,
    previewMode,
    appearance: cloneAppearance(preset),
  };
}

export function AvatarEditorFixture() {
  const initial = useRef(readInitialOptions()).current;
  const [open, setOpen] = useState(initial.initialOpen);
  const [saveMode, setSaveMode] = useState<SaveMode>(initial.saveMode);
  const [saving, setSaving] = useState(false);
  const [previewMode, setPreviewMode] = useState<PreviewMode>(initial.previewMode);
  const [confirmed, setConfirmed] = useState<AvatarAppearance>(initial.appearance);
  const [statusMessage, setStatusMessage] = useState<string>('');

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const shouldRestoreFocusRef = useRef(false);

  useEffect(() => {
    if (!open && shouldRestoreFocusRef.current) {
      shouldRestoreFocusRef.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  const handleSave = useCallback(
    async (next: AvatarAppearance): Promise<AvatarAppearance> => {
      setSaving(true);
      try {
        if (saveMode === 'slow') {
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
        if (saveMode === 'fail') {
          throw new Error('Fixture simulated save error');
        }
        const saved = cloneAppearance(next);
        setConfirmed(saved);
        setStatusMessage('Saved local fixture appearance.');
        shouldRestoreFocusRef.current = true;
        setOpen(false);
        return saved;
      } finally {
        setSaving(false);
      }
    },
    [saveMode],
  );

  const handleCancel = useCallback(() => {
    setStatusMessage('Cancelled edit.');
    shouldRestoreFocusRef.current = true;
    setOpen(false);
  }, []);

  const confirmedSummary = confirmed.set
    ? `${WARDROBE.sets[confirmed.set]?.name ?? confirmed.set} · ${WARDROBE.hair[confirmed.hair] ?? confirmed.hair}`
    : `${confirmed.top} · ${confirmed.bottom} · ${WARDROBE.hair[confirmed.hair] ?? confirmed.hair}`;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-surface text-fg">
      {!initial.clean ? (
        <div
          data-testid="fixture-bar"
          className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-line bg-surface-1 px-2 py-1 text-xs sm:gap-2 sm:px-4 sm:py-2"
        >
          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
            <span className="hidden font-bold text-primary sm:inline">088B Fixture</span>
            <Button
              ref={triggerRef}
              type="button"
              variant={open ? 'secondary' : 'default'}
              disabled={saving}
              className="px-2 text-sm sm:px-4 sm:text-base"
              onClick={() => setOpen((prev) => !prev)}
            >
              {open ? 'Close editor' : 'Edit avatar'}
            </Button>

            <label className="inline-flex items-center gap-2 text-fg-muted">
              <span className="sr-only sm:not-sr-only">Save</span>
              <select
                aria-label="Fixture save mode"
                value={saveMode}
                onChange={(e) => setSaveMode(e.target.value as SaveMode)}
                className="min-h-11 rounded-xl border border-control bg-surface-2 px-2 text-sm text-fg sm:px-3"
              >
                <option value="ok">OK</option>
                <option value="fail">Fail</option>
                <option value="slow">Slow</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-2 text-fg-muted">
              <span className="sr-only sm:not-sr-only">Preview</span>
              <select
                aria-label="Fixture preview mode"
                value={previewMode}
                onChange={(e) => setPreviewMode(e.target.value as PreviewMode)}
                className="min-h-11 rounded-xl border border-control bg-surface-2 px-2 text-sm text-fg sm:px-3"
              >
                <option value="auto">Auto (3D)</option>
                <option value="static">Static (2D)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
            {Object.keys(PRESETS).map((key) => (
              <Button
                key={key}
                type="button"
                variant="ghost"
                className="px-2 text-xs sm:px-4 sm:text-base"
                onClick={() => {
                  setConfirmed(cloneAppearance(PRESETS[key]));
                  setStatusMessage(`Loaded preset: ${key}`);
                }}
              >
                {key}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      <main className="min-h-0 flex-1 overflow-hidden">
        {open ? (
          <AvatarEditor
            value={confirmed}
            onSave={handleSave}
            onCancel={handleCancel}
            previewMode={previewMode}
          />
        ) : (
          <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center gap-6 p-6 text-center">
            <div className="size-64 overflow-hidden rounded-2xl border border-line bg-surface-1">
              <AvatarStaticPreview appearance={confirmed} pose="stand" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-bold text-fg">Confirmed avatar</h1>
              <p className="text-sm text-fg-muted">{confirmedSummary}</p>
              {statusMessage ? (
                <p role="status" className="text-xs text-primary">
                  {statusMessage}
                </p>
              ) : null}
            </div>
            <Button
              ref={initial.clean ? triggerRef : undefined}
              type="button"
              variant="default"
              size="lg"
              onClick={() => setOpen(true)}
            >
              Edit avatar
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
