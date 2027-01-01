import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, Compass, RotateCcw, RotateCw } from 'lucide-react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
  AvatarStaticPreview,
  HairThumbnail,
  SkinThumbnail,
  STAGE_BG,
} from './AvatarStaticPreview';
import {
  appearancesEqual,
  applyAppearanceChange,
  cloneAppearance,
  compatibilityNote,
  disabledAccessories,
} from './rules';
import type {
  AppearanceChange,
  AvatarAppearance,
  AvatarEditorProps,
  AvatarPose,
  AvatarStageController,
  AvatarStageFactory,
} from './types';
import { toCssHex, WARDROBE } from './wardrobe';

const POSES: Array<{ value: AvatarPose; label: string }> = [
  { value: 'stand', label: 'Standing' },
  { value: 'sit', label: 'Sitting' },
  { value: 'walk', label: 'Walk' },
];

// Loaded on demand: the feature index must not pull in three.js.
const loadAvatarStage: AvatarStageFactory = async (options) =>
  (await import('./avatarStage')).createAvatarStage(options);

type EditorTab = 'skins' | 'clothes' | 'hair' | 'body';

function SwatchRadio({
  name,
  value,
  label,
  hex,
  checked,
  onChange,
}: {
  name: string;
  value: string | number;
  label: string;
  hex: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label
      title={label}
      className="relative inline-flex min-h-11 min-w-11 items-center justify-center"
    >
      <input
        type="radio"
        name={name}
        value={String(value)}
        checked={checked}
        onChange={onChange}
        aria-label={label}
        className="peer sr-only"
      />
      <span
        className="flex size-11 items-center justify-center rounded-full border border-control bg-surface-2 peer-checked:border-2 peer-checked:border-primary peer-checked:bg-primary-tint peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus hover:border-fg-muted"
      >
        <span
          className="size-8 rounded-full border border-line"
          style={{ backgroundColor: toCssHex(hex) }}
        />
      </span>
    </label>
  );
}

function PillOption({
  type,
  name,
  value,
  label,
  checked,
  disabled = false,
  dotHex,
  onChange,
}: {
  type: 'radio' | 'checkbox';
  name: string;
  value: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  dotHex?: string;
  onChange: () => void;
}) {
  return (
    <label className="relative inline-flex min-h-11 min-w-11">
      <input
        type={type}
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="peer sr-only"
      />
      <span
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-control bg-surface-2 px-3 py-2 text-sm font-normal text-fg peer-checked:border-primary peer-checked:bg-primary-tint peer-checked:font-bold peer-checked:text-primary peer-disabled:border-dashed peer-disabled:opacity-50 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-enabled:hover:border-fg-muted"
      >
        {dotHex ? (
          <span
            aria-hidden="true"
            className="size-4 shrink-0 rounded-full border border-control"
            style={{ backgroundColor: toCssHex(dotHex) }}
          />
        ) : null}
        <span>{label}</span>
      </span>
    </label>
  );
}

export function AvatarEditor({
  value,
  onSave,
  onCancel,
  assetBase = '/hall/',
  previewMode = 'auto',
  createStage = loadAvatarStage,
}: AvatarEditorProps) {
  const headingId = useId();
  const [confirmed, setConfirmed] = useState<AvatarAppearance>(() => cloneAppearance(value));
  const [draft, setDraft] = useState<AvatarAppearance>(() => cloneAppearance(value));
  const [pose, setPose] = useState<AvatarPose>('stand');
  const [tab, setTab] = useState<EditorTab>('skins');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  const optionsRef = useRef<HTMLDivElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<AvatarStageController | null>(null);
  const mountedRef = useRef(true);
  const savingRef = useRef(false);
  const packReqIdRef = useRef(0);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const poseRef = useRef(pose);
  poseRef.current = pose;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const confirmedRef = useRef(confirmed);
  confirmedRef.current = confirmed;

  useEffect(() => {
    const next = cloneAppearance(value);
    const previous = confirmedRef.current;
    setConfirmed(next);
    // An unsaved draft survives a refresh; Cancel then returns to `next`.
    setDraft((current) => (appearancesEqual(current, previous) ? next : current));
  }, [value]);

  const isStaticMode = previewMode === 'static' || webglFallback;
  const isDirty = useMemo(() => !appearancesEqual(draft, confirmed), [draft, confirmed]);

  const syncStageAppearance = useCallback(async (next: AvatarAppearance) => {
    const stage = stageRef.current;
    if (!stage) return;
    const reqId = ++packReqIdRef.current;
    let ok = false;
    try {
      ok = await stage.applyAppearance(next);
    } catch {
      // Rejected and unsuccessful pack requests share the same recovery control.
    }
    if (stage !== stageRef.current || reqId !== packReqIdRef.current) return;
    setPackError(ok ? null : 'That look could not be loaded right now. Check your connection and try again.');
  }, []);

  useEffect(() => {
    if (previewMode === 'static') {
      stageRef.current?.dispose();
      stageRef.current = null;
      setWebglFallback(false);
      return;
    }

    const container = stageContainerRef.current;
    if (!container) return;

    let cancelled = false;
    const abortController = new AbortController();
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', 'Interactive 3D avatar preview. Drag left or right to rotate.');
    canvas.className = 'block h-full w-full';
    container.replaceChildren(canvas);

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const mountStage = async () => {
      try {
        const controller = await createStage({
          canvas,
          assetBase,
          appearance: draftRef.current,
          pose: poseRef.current,
          reducedMotion,
          signal: abortController.signal,
          onContextLost: () => {
            if (cancelled) return;
            if (stageRef.current) {
              stageRef.current.dispose();
              stageRef.current = null;
            }
            if (mountedRef.current) {
              setWebglFallback(true);
            }
          },
        });
        if (cancelled || !mountedRef.current) {
          controller.dispose();
          return;
        }
        stageRef.current = controller;
        setWebglFallback(false);
        controller.setPose(poseRef.current);
        void syncStageAppearance(draftRef.current);
      } catch {
        if (!cancelled && mountedRef.current) {
          setWebglFallback(true);
        }
      }
    };

    void mountStage();

    return () => {
      cancelled = true;
      abortController.abort();
      stageRef.current?.dispose();
      stageRef.current = null;
      canvas.remove();
    };
  }, [assetBase, createStage, previewMode, syncStageAppearance]);

  useEffect(() => {
    setPackError(null);
    void syncStageAppearance(draft);
  }, [draft, syncStageAppearance]);

  useEffect(() => {
    stageRef.current?.setPose(pose);
  }, [pose]);

  const handleChange = (change: AppearanceChange) => {
    setDraft((prev) => applyAppearanceChange(prev, change));
    setSaveError(null);
  };

  const handleCancel = useCallback(() => {
    if (savingRef.current) return;
    const reverted = cloneAppearance(confirmed);
    setDraft(reverted);
    setSaveError(null);
    onCancel();
  }, [confirmed, onCancel]);

  const handleSave = useCallback(async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    const snapshot = cloneAppearance(draftRef.current);

    try {
      const saved = await onSave(snapshot);
      if (!mountedRef.current) return;
      const normalized = cloneAppearance(saved);
      setConfirmed(normalized);
      setDraft(normalized);
      setSaveError(null);
    } catch (err) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error && err.message
          ? `Could not save your avatar (${err.message}). Try again.`
          : 'Could not save your avatar. Check your connection and try again.';
      setSaveError(message);
    } finally {
      savingRef.current = false;
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  }, [onSave]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleCancel();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [handleCancel]);

  const activeSet = draft.set ? WARDROBE.sets[draft.set] : undefined;
  const blockedAcc = disabledAccessories(draft);
  const compatNote = compatibilityNote(draft);
  const activeHairColorKey = draft.hairColor ?? 'hair_black';
  const activeHairColorName = WARDROBE.hairColor[activeHairColorKey]?.[0] ?? 'Black';
  const activeTipsName = draft.tips ? WARDROBE.hairColor[draft.tips]?.[0] ?? draft.tips : 'None';
  const activeTopColorName =
    WARDROBE.topColors.find((c) => c.value === draft.topColor)?.label ?? draft.topColor;
  const activeBottomColorName =
    WARDROBE.bottomColors.find((c) => c.value === draft.bottomColor)?.label ?? draft.bottomColor;

  const naturalHairColors = Object.entries(WARDROBE.hairColor).filter(
    ([, entry]) => entry[3] === 'Natural',
  );
  const boldHairColors = Object.entries(WARDROBE.hairColor).filter(
    ([, entry]) => entry[3] === 'Bold',
  );

  const activeError = saveError ?? (isStaticMode ? null : packError);

  useEffect(() => {
    const options = optionsRef.current;
    if (options) options.scrollTop = alertRef.current?.offsetHeight ?? 0;
  }, [tab]);

  useEffect(() => {
    const options = optionsRef.current;
    if (activeError && options && !options.contains(document.activeElement)) {
      options.scrollTop = 0;
    }
  }, [activeError]);

  return (
    <section
      aria-labelledby={headingId}
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-fg lg:flex-row"
    >
      {/* Leave room for the options panel when the editor is short. */}
      <div
        className="relative flex h-[min(50%,max(16.5rem,calc(100%_-_22rem)))] w-full shrink-0 flex-col overflow-hidden bg-surface lg:h-full lg:flex-1"
        style={isStaticMode ? { backgroundColor: STAGE_BG } : undefined}
      >
        {/* On phones the turntable buttons stand in a column beside the avatar, never on it. */}
        <div className={`relative min-h-0 w-full flex-1 ${isStaticMode ? '' : 'max-lg:pr-14'}`}>
          {isStaticMode ? (
            <AvatarStaticPreview appearance={draft} pose={pose} className="h-full w-full" />
          ) : (
            <div ref={stageContainerRef} className="h-full w-full" />
          )}
        </div>

        {/* Pose bar (below canvas on mobile, bottom-centered with turntable on desktop) */}
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-1 px-2 py-1 sm:gap-2 lg:pointer-events-none lg:absolute lg:inset-x-0 lg:bottom-3 lg:z-10 lg:flex-row lg:p-0">
          <fieldset className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-line bg-surface-1 p-1">
            <legend className="sr-only">Pose</legend>
            {POSES.map((item) => (
              <label key={item.value} className="relative inline-flex min-h-11 min-w-11">
                <input
                  type="radio"
                  name="pose"
                  value={item.value}
                  checked={pose === item.value}
                  onChange={() => setPose(item.value)}
                  className="peer sr-only"
                />
                <span className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl px-2 py-2 sm:px-3 text-sm font-normal text-fg-muted peer-checked:bg-surface-3 peer-checked:font-bold peer-checked:text-fg peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-enabled:hover:text-fg">
                  {item.label}
                </span>
              </label>
            ))}
          </fieldset>

          {!isStaticMode ? (
            <div
              role="group"
              aria-label="Turntable view controls"
              className="pointer-events-auto absolute right-1 top-1 flex flex-col gap-1 rounded-2xl border border-line bg-surface-1 px-0.5 lg:static lg:flex-row lg:gap-2 lg:px-1 lg:py-1"
            >
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label="Turn left"
                title="Turn left"
                onClick={() => stageRef.current?.turnBy(-0.5)}
              >
                <RotateCcw className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label="Reset view"
                title="Reset view"
                onClick={() => stageRef.current?.resetView()}
              >
                <Compass className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label="Turn right"
                title="Turn right"
                onClick={() => stageRef.current?.turnBy(0.5)}
              >
                <RotateCw className="size-4" aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Right / bottom editor panel */}
      <div className="flex min-h-0 flex-1 flex-col rounded-t-2xl border-t border-line bg-surface-1 lg:w-96 lg:flex-none lg:rounded-none lg:border-t-0 lg:border-l">
        <header className="shrink-0 border-b border-line px-4 py-2 lg:py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={headingId} className="font-display text-xl font-bold text-fg">
              Edit avatar
            </h2>
            {isDirty ? <Badge variant="primary">Unsaved changes</Badge> : null}
          </div>
          <p className="mt-1 max-w-prose text-sm text-fg-muted">
            People in rooms you join see this outfit. In the hall you walk without a name.
          </p>
        </header>

        <Tabs
          value={tab}
          onValueChange={(next) => setTab(next as EditorTab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="shrink-0 border-b border-line bg-surface-1 px-3 py-1 lg:py-2">
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="skins" className="px-2 sm:px-4">
                Skins
              </TabsTrigger>
              <TabsTrigger value="clothes" className="px-2 sm:px-4">
                Clothes
              </TabsTrigger>
              <TabsTrigger value="hair" className="px-2 sm:px-4">
                Hair
              </TabsTrigger>
              <TabsTrigger value="body" className="px-2 sm:px-4">
                Body
              </TabsTrigger>
            </TabsList>
          </div>

          <div
            ref={optionsRef}
            data-testid="avatar-editor-scroll"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 scroll-pt-4 scroll-pb-4"
            onFocusCapture={({ target }) => {
              if (target instanceof HTMLInputElement) {
                target.labels?.[0]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
              }
            }}
          >
            {activeError ? (
              <div ref={alertRef} className="mb-4 rounded-xl border border-line bg-danger-tint p-3 text-sm text-fg">
                <div role="alert" className="flex items-start gap-2">
                  <AlertCircle className="mt-1 size-4 shrink-0 text-danger" aria-hidden="true" />
                  <span>{activeError}</span>
                </div>
                {!saveError ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="mt-2"
                    onClick={() => void syncStageAppearance(draft)}
                  >
                    Retry preview
                  </Button>
                ) : null}
              </div>
            ) : null}

            <TabsContent value="skins" className="space-y-6">
              <fieldset className="space-y-3">
                <legend className="text-sm font-bold text-fg">Full outfits</legend>
                <div className="grid grid-cols-3 gap-2">
                  <label className="relative flex min-h-11 min-w-11">
                    <input
                      type="radio"
                      name="set"
                      value=""
                      checked={!draft.set}
                      onChange={() => handleChange({ kind: 'set', value: undefined })}
                      className="peer absolute inset-0 size-full opacity-0"
                    />
                    <span className="flex w-full flex-col overflow-hidden rounded-xl border border-control bg-surface-2 pb-2 text-center text-xs font-normal text-fg peer-checked:border-primary peer-checked:bg-primary-tint peer-checked:font-bold peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-enabled:hover:border-fg-muted">
                      <SkinThumbnail appearance={draft} />
                      <span className="mt-1 px-1">My clothes</span>
                    </span>
                  </label>

                  {Object.entries(WARDROBE.sets).map(([setKey, setDef]) => (
                    <label key={setKey} className="relative flex min-h-11 min-w-11">
                      <input
                        type="radio"
                        name="set"
                        value={setKey}
                        checked={draft.set === setKey}
                        onChange={() => handleChange({ kind: 'set', value: setKey })}
                        className="peer absolute inset-0 size-full opacity-0"
                      />
                      <span className="flex w-full flex-col overflow-hidden rounded-xl border border-control bg-surface-2 pb-2 text-center text-xs font-normal text-fg peer-checked:border-primary peer-checked:bg-primary-tint peer-checked:font-bold peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-enabled:hover:border-fg-muted">
                        <SkinThumbnail setKey={setKey} appearance={draft} />
                        <span className="mt-1 px-1">{setDef.name}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {activeSet ? (
                <div className="space-y-4 border-t border-line pt-4">
                  <p className="text-sm text-fg-muted">
                    <span className="font-bold text-fg">{activeSet.name}</span> {activeSet.note}.
                    {activeSet.why ? ` ${activeSet.why}` : ''}
                  </p>

                  {activeSet.cuts ? (
                    <fieldset className="space-y-2">
                      <legend className="text-sm font-bold text-fg">Style</legend>
                      <div className="flex flex-wrap gap-2">
                        {activeSet.cuts.map(([cutName], idx) => (
                          <PillOption
                            key={cutName}
                            type="radio"
                            name="cut"
                            value={String(idx)}
                            label={cutName}
                            checked={(draft.cut ?? 0) === idx}
                            onChange={() => handleChange({ kind: 'cut', value: idx })}
                          />
                        ))}
                      </div>
                    </fieldset>
                  ) : null}

                  <fieldset className="space-y-2">
                    <legend className="text-sm font-bold text-fg">Colour</legend>
                    <div className="flex flex-wrap gap-2">
                      {activeSet.ways.map(([wayName, , dotHex], idx) => (
                        <PillOption
                          key={wayName}
                          type="radio"
                          name="way"
                          value={String(idx)}
                          label={wayName}
                          dotHex={dotHex}
                          checked={(draft.way ?? 0) === idx}
                          onChange={() => handleChange({ kind: 'way', value: idx })}
                        />
                      ))}
                    </div>
                  </fieldset>
                </div>
              ) : null}
            </TabsContent>

            <TabsContent value="clothes" className="space-y-6">
              {activeSet ? (
                <p className="rounded-xl bg-surface-2 p-3 text-sm text-fg-muted">
                  You are wearing {activeSet.name}. Pick a top or bottoms to go back to your own
                  clothes.
                </p>
              ) : null}

              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-fg">Top</legend>
                <div className="flex flex-wrap gap-2">
                  {WARDROBE.tops.map((item) => (
                    <PillOption
                      key={item.value}
                      type="radio"
                      name="top"
                      value={item.value}
                      label={item.label}
                      checked={draft.top === item.value}
                      onChange={() => handleChange({ kind: 'top', value: item.value })}
                    />
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-fg">
                  Top colour <span className="font-normal text-fg-muted">{activeTopColorName}</span>
                </legend>
                <div className="flex flex-wrap gap-2">
                  {WARDROBE.topColors.map((swatch) => (
                    <SwatchRadio
                      key={swatch.value}
                      name="topColor"
                      value={swatch.value}
                      label={swatch.label}
                      hex={swatch.hex}
                      checked={draft.topColor === swatch.value}
                      onChange={() => handleChange({ kind: 'topColor', value: swatch.value })}
                    />
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-fg">Bottoms</legend>
                <div className="flex flex-wrap gap-2">
                  {WARDROBE.bottoms.map((item) => (
                    <PillOption
                      key={item.value}
                      type="radio"
                      name="bottom"
                      value={item.value}
                      label={item.label}
                      checked={draft.bottom === item.value}
                      onChange={() => handleChange({ kind: 'bottom', value: item.value })}
                    />
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-fg">
                  Bottoms colour{' '}
                  <span className="font-normal text-fg-muted">{activeBottomColorName}</span>
                </legend>
                <div className="flex flex-wrap gap-2">
                  {WARDROBE.bottomColors.map((swatch) => (
                    <SwatchRadio
                      key={swatch.value}
                      name="bottomColor"
                      value={swatch.value}
                      label={swatch.label}
                      hex={swatch.hex}
                      checked={draft.bottomColor === swatch.value}
                      onChange={() => handleChange({ kind: 'bottomColor', value: swatch.value })}
                    />
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-fg">Extras</legend>
                <div className="flex flex-wrap gap-2">
                  {WARDROBE.accessories.map((item) => {
                    const isBlocked = blockedAcc.includes(item.value);
                    const isChecked = draft.acc.includes(item.value) && !isBlocked;
                    return (
                      <PillOption
                        key={item.value}
                        type="checkbox"
                        name="acc"
                        value={item.value}
                        label={item.label}
                        checked={isChecked}
                        disabled={isBlocked}
                        onChange={() => handleChange({ kind: 'toggleAcc', value: item.value })}
                      />
                    );
                  })}
                </div>
                {compatNote ? <p className="text-sm text-fg-muted">{compatNote}</p> : null}
              </fieldset>
            </TabsContent>

            <TabsContent value="hair" className="space-y-6">
              <fieldset className="space-y-3">
                <legend className="text-sm font-bold text-fg">Hairstyle</legend>
                <div className="grid grid-cols-3 gap-2">
                  {Object.entries(WARDROBE.hair).map(([hairKey, hairName]) => (
                    <label key={hairKey} className="relative flex min-h-11 min-w-11">
                      <input
                        type="radio"
                        name="hair"
                        value={hairKey}
                        checked={draft.hair === hairKey}
                        onChange={() => handleChange({ kind: 'hair', value: hairKey })}
                        className="peer absolute inset-0 size-full opacity-0"
                      />
                      <span className="flex w-full flex-col overflow-hidden rounded-xl border border-control bg-surface-2 pb-2 text-center text-xs font-normal text-fg peer-checked:border-primary peer-checked:bg-primary-tint peer-checked:font-bold peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-enabled:hover:border-fg-muted">
                        <HairThumbnail hairKey={hairKey} appearance={draft} />
                        <span className="mt-1 px-1">{hairName}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="text-sm font-bold text-fg">
                  Hair colour{' '}
                  <span className="font-normal text-fg-muted">{activeHairColorName}</span>
                </legend>
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {naturalHairColors.map(([key, [label, hex]]) => (
                      <SwatchRadio
                        key={key}
                        name="hairColor"
                        value={key}
                        label={label}
                        hex={hex}
                        checked={activeHairColorKey === key}
                        onChange={() => handleChange({ kind: 'hairColor', value: key })}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {boldHairColors.map(([key, [label, hex]]) => (
                      <SwatchRadio
                        key={key}
                        name="hairColor"
                        value={key}
                        label={label}
                        hex={hex}
                        checked={activeHairColorKey === key}
                        onChange={() => handleChange({ kind: 'hairColor', value: key })}
                      />
                    ))}
                  </div>
                </div>
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="text-sm font-bold text-fg">
                  Dyed tips <span className="font-normal text-fg-muted">{activeTipsName}</span>
                </legend>
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <PillOption
                      type="radio"
                      name="tips"
                      value=""
                      label="None"
                      checked={!draft.tips}
                      onChange={() => handleChange({ kind: 'tips', value: undefined })}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {naturalHairColors.map(([key, [label, hex]]) => (
                      <SwatchRadio
                        key={key}
                        name="tips"
                        value={key}
                        label={label}
                        hex={hex}
                        checked={draft.tips === key}
                        onChange={() => handleChange({ kind: 'tips', value: key })}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {boldHairColors.map(([key, [label, hex]]) => (
                      <SwatchRadio
                        key={key}
                        name="tips"
                        value={key}
                        label={label}
                        hex={hex}
                        checked={draft.tips === key}
                        onChange={() => handleChange({ kind: 'tips', value: key })}
                      />
                    ))}
                  </div>
                </div>
              </fieldset>
            </TabsContent>

            <TabsContent value="body" className="space-y-6">
              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-fg">
                  Skin tone <span className="font-normal text-fg-muted">Tone {draft.skin}</span>
                </legend>
                <div className="flex flex-wrap gap-2">
                  {WARDROBE.skinTones.map((tone) => (
                    <SwatchRadio
                      key={tone.value}
                      name="skin"
                      value={tone.value}
                      label={tone.label}
                      hex={tone.hex}
                      checked={draft.skin === tone.value}
                      onChange={() => handleChange({ kind: 'skin', value: tone.value })}
                    />
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-fg">Face</legend>
                <div className="flex flex-wrap gap-2">
                  {WARDROBE.faces.map((item) => (
                    <PillOption
                      key={item.value}
                      type="radio"
                      name="face"
                      value={item.value}
                      label={item.label}
                      checked={draft.face === item.value}
                      onChange={() => handleChange({ kind: 'face', value: item.value })}
                    />
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-fg">Body</legend>
                <div className="flex flex-wrap gap-2">
                  {WARDROBE.bodies.map((item) => (
                    <PillOption
                      key={item.value}
                      type="radio"
                      name="body"
                      value={item.value}
                      label={item.label}
                      checked={(draft.body ?? 'Regular') === item.value}
                      onChange={() => handleChange({ kind: 'body', value: item.value })}
                    />
                  ))}
                </div>
              </fieldset>
            </TabsContent>
          </div>
        </Tabs>

        <footer
          data-testid="avatar-editor-actions"
          className="sticky bottom-0 z-10 grid shrink-0 grid-cols-2 gap-2 border-t border-line bg-surface-1 px-4 py-2 lg:py-4"
        >
          <Button type="button" variant="default" size="lg" disabled={saving} onClick={handleSave}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
          <Button type="button" variant="secondary" size="lg" disabled={saving} onClick={handleCancel}>
            Cancel
          </Button>
        </footer>
      </div>
    </section>
  );
}
