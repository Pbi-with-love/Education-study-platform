import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  AvatarEditor,
  DEFAULT_APPEARANCE,
  type AvatarAppearance,
  type AvatarPose,
  type AvatarStageController,
  type AvatarStageFactory,
} from '../../src/features/hall-avatar';
import { WARDROBE } from '../../src/features/hall-avatar/wardrobe';
import {
  appearancesEqual,
  applyAppearanceChange,
  compatibilityNote,
  computeTipsMultiplier,
  disabledAccessories,
  grooveHeadphoneHair,
  plainFallbackAppearance,
  requiredPackFiles,
  resolveDressPlan,
  shapeVertices,
  wornAccessories,
} from '../../src/features/hall-avatar/rules';

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const BASE_APPEARANCE: AvatarAppearance = {
  skin: 2,
  face: 'A',
  hair: 'Tousled',
  hairColor: 'hair_black',
  top: 'Sweater',
  topColor: 'rust',
  bottom: 'Trousers',
  bottomColor: 'charcoal',
  acc: ['Headphones', 'Beanie', 'Backpack'],
  body: 'Regular',
  shoes: 'shoe_grey',
  packColor: 'forest',
  hatColor: 'beanie',
};

describe('088B wardrobe catalog and pure rules', () => {
  it('defines 8 approved skins with 3 colourways each, Academy cuts, 12 hairstyles, 12 hair colours and body options', () => {
    const skinKeys = Object.keys(WARDROBE.sets);
    expect(skinKeys).toEqual([
      'AoDai',
      'Academy',
      'Scholar',
      'Astronaut',
      'Cat',
      'Raincoat',
      'Gardener',
      'Winter',
    ]);
    for (const key of skinKeys) {
      expect(WARDROBE.sets[key].ways).toHaveLength(3);
    }

    expect(WARDROBE.sets.Academy.cuts).toEqual([
      ['Trousers and tie', 'Academy'],
      ['Skirt and bow', 'AcademySkirt'],
    ]);

    expect(Object.keys(WARDROBE.hair)).toEqual([
      'Tousled',
      'Curly',
      'Bob',
      'Bun',
      'Long',
      'Crop',
      'Ponytail',
      'Braids',
      'Afro',
      'TwoBlock',
      'Wolf',
      'HalfBun',
    ]);

    const hairColors = Object.keys(WARDROBE.hairColor);
    expect(hairColors).toHaveLength(12);
    expect(hairColors.filter((k) => WARDROBE.hairColor[k][3] === 'Natural')).toHaveLength(6);
    expect(hairColors.filter((k) => WARDROBE.hairColor[k][3] === 'Bold')).toHaveLength(6);

    expect(WARDROBE.skinTones.map((t) => t.value)).toEqual([1, 2, 3, 4, 5]);
    expect(WARDROBE.faces.map((f) => f.value)).toEqual(['A', 'B', 'C']);
    expect(WARDROBE.bodies.map((b) => b.value)).toEqual(['Slim', 'Regular', 'Broad']);
    expect(WARDROBE.tops.map((t) => t.value)).toEqual(['Sweater', 'Hoodie', 'Vest', 'Cardigan']);
    expect(WARDROBE.bottoms.map((b) => b.value)).toEqual(['Trousers', 'Wide']);
    expect(WARDROBE.accessories.map((a) => a.value)).toEqual([
      'Glasses',
      'Beanie',
      'Headphones',
      'Backpack',
    ]);
    expect(DEFAULT_APPEARANCE.skin).toBeGreaterThanOrEqual(1);
    expect(DEFAULT_APPEARANCE.skin).toBeLessThanOrEqual(5);
  });

  it('preserves base clothes, optional keys, and displaced accessories when toggling skins on and off', () => {
    const withAoDai = applyAppearanceChange(BASE_APPEARANCE, { kind: 'set', value: 'AoDai' });
    expect(withAoDai.set).toBe('AoDai');
    expect(withAoDai.way).toBe(0);
    expect(withAoDai.cut).toBe(0);
    expect(withAoDai.skin).toBe(2);
    expect(withAoDai.top).toBe('Sweater');
    expect(withAoDai.topColor).toBe('rust');
    expect(withAoDai.bottom).toBe('Trousers');
    expect(withAoDai.bottomColor).toBe('charcoal');
    expect(withAoDai.shoes).toBe('shoe_grey');
    expect(withAoDai.packColor).toBe('forest');
    expect(withAoDai.hatColor).toBe('beanie');
    expect(wornAccessories(withAoDai)).toEqual(['Headphones', 'Backpack']);
    expect(disabledAccessories(withAoDai)).toEqual(['Beanie']);
    expect(compatibilityNote(withAoDai)).toMatch(/khăn đóng/i);

    const withGlasses = applyAppearanceChange(withAoDai, { kind: 'toggleAcc', value: 'Glasses' });
    expect(withGlasses.acc).toContain('Beanie');
    expect(withGlasses.acc).toContain('Glasses');

    const backToBase = applyAppearanceChange(withGlasses, { kind: 'set', value: undefined });
    expect(backToBase.set).toBeUndefined();
    expect(backToBase.top).toBe('Sweater');
    expect(backToBase.topColor).toBe('rust');
    expect(backToBase.bottom).toBe('Trousers');
    expect(backToBase.bottomColor).toBe('charcoal');
    expect(backToBase.shoes).toBe('shoe_grey');
    expect(backToBase.packColor).toBe('forest');
    expect(backToBase.hatColor).toBe('beanie');
    expect(wornAccessories(backToBase)).toEqual(['Headphones', 'Beanie', 'Backpack', 'Glasses']);

    const pickedTop = applyAppearanceChange(withAoDai, { kind: 'top', value: 'Cardigan' });
    expect(pickedTop.set).toBeUndefined();
    expect(pickedTop.top).toBe('Cardigan');
    expect(pickedTop.bottom).toBe('Trousers');
    expect(pickedTop.skin).toBe(2);
  });

  it('resolves hat, hood, hair, gloves, Academy cuts, colourways, tips and on-demand pack files', () => {
    const beaniePlan = resolveDressPlan({
      ...BASE_APPEARANCE,
      set: undefined,
      hair: 'Bob',
      acc: ['Beanie'],
    });
    expect(beaniePlan.parts).toContain('Avatar_Hair_Bob_Hat');
    expect(beaniePlan.parts).toContain('Avatar_Top_Sweater');
    expect(beaniePlan.parts).toContain('Avatar_Bottom_Trousers');
    expect(beaniePlan.parts).toContain('Avatar_Shoes');
    expect(beaniePlan.swap.shoe_green).toBe('shoe_grey');
    expect(beaniePlan.swap.pack).toBe('forest');
    expect(beaniePlan.swap.skin1).toBe('skin2');

    const academyPlan = resolveDressPlan({
      ...BASE_APPEARANCE,
      set: 'Academy',
      cut: 1,
      way: 1,
      acc: ['Glasses'],
    });
    expect(academyPlan.parts).toContain('Avatar_Skin_AcademySkirt');
    expect(academyPlan.parts).not.toContain('Avatar_Top_Sweater');
    expect(academyPlan.swap.blazer).toBe('wine');
    expect(academyPlan.swap.blazer_dk).toBe('wine_dk');
    expect(academyPlan.swap.flannel).toBe('sand');
    expect(academyPlan.swap.tie).toBe('blazer');

    const astroPlan = resolveDressPlan({
      ...BASE_APPEARANCE,
      set: 'Astronaut',
      hair: 'Curly',
      acc: ['Beanie', 'Headphones', 'Backpack', 'Glasses'],
    });
    expect(astroPlan.parts).toContain('Avatar_Hair_Curly_Hood');
    expect(astroPlan.parts).toContain('Avatar_Acc_Glasses');
    expect(astroPlan.parts).not.toContain('Avatar_Acc_Beanie');
    expect(astroPlan.parts).not.toContain('Avatar_Acc_Headphones');
    expect(astroPlan.parts).not.toContain('Avatar_Acc_Backpack');
    expect(astroPlan.hands).toEqual({
      skin1: 'suit_dk',
      skin1_s: 'suit_dk',
      skin1_b: 'suit_dk',
      skin1_l: 'suit_dk',
    });

    const gardenerPlan = resolveDressPlan({
      ...BASE_APPEARANCE,
      set: 'Gardener',
      hair: 'Braids',
      acc: ['Beanie', 'Headphones', 'Backpack'],
    });
    expect(gardenerPlan.parts).toContain('Avatar_Hair_Braids_Hat');
    expect(gardenerPlan.parts).toContain('Avatar_Acc_Backpack');
    expect(gardenerPlan.parts).not.toContain('Avatar_Acc_Headphones');
    expect(gardenerPlan.hands?.skin1).toBe('glove');

    expect(computeTipsMultiplier({ ...BASE_APPEARANCE, tips: undefined })).toBeNull();
    const tipsMult = computeTipsMultiplier({
      ...BASE_APPEARANCE,
      hairColor: 'hair_black',
      tips: 'hair_rose',
    });
    expect(tipsMult).not.toBeNull();
    expect(tipsMult![0]).toBeGreaterThan(1);

    expect(requiredPackFiles({ ...BASE_APPEARANCE, set: undefined, hair: 'Tousled' })).toEqual([]);
    expect(requiredPackFiles({ ...BASE_APPEARANCE, set: 'AoDai', hair: 'Tousled' })).toEqual([
      'skin_AoDai',
    ]);
    expect(requiredPackFiles({ ...BASE_APPEARANCE, set: 'Cat', hair: 'Tousled' })).toEqual([
      'skin_Cat',
      'hair_Hood',
    ]);
    expect(requiredPackFiles({ ...BASE_APPEARANCE, set: 'Cat', hair: 'Afro' })).toEqual([
      'skin_Cat',
      'hair_Afro',
    ]);
    expect(requiredPackFiles({ ...BASE_APPEARANCE, set: undefined, hair: 'Ponytail' })).toEqual([
      'hair_Ponytail',
    ]);

    const plain = plainFallbackAppearance({ ...BASE_APPEARANCE, set: 'Winter', hair: 'Wolf' });
    expect(plain.set).toBeUndefined();
    expect(plain.hair).toBe('Tousled');
  });

  it('applies pure body shaping and headphone hair groove math deterministically', () => {
    const regular = new Float32Array([0.12, 0.82, 0.05, 0.1, 1.25, 0.02]);
    const slim = new Float32Array(regular);
    const broad = new Float32Array(regular);

    shapeVertices(regular, 'Regular');
    shapeVertices(slim, 'Slim');
    shapeVertices(broad, 'Broad');

    expect(slim[0]).toBeLessThan(regular[0]);
    expect(broad[0]).toBeGreaterThan(regular[0]);
    expect(slim[3]).toBeCloseTo(regular[3], 5);
    expect(broad[3]).toBeCloseTo(regular[3], 5);

    const hairPos = new Float32Array([0.28, 1.32, -0.018]);
    grooveHeadphoneHair(hairPos);
    expect(hairPos[0]).toBeLessThan(0.28);

    expect(
      appearancesEqual(BASE_APPEARANCE, { ...BASE_APPEARANCE, acc: [...BASE_APPEARANCE.acc] }),
    ).toBe(true);
    expect(appearancesEqual(BASE_APPEARANCE, { ...BASE_APPEARANCE, skin: 4 })).toBe(false);
  });
});

describe('088B AvatarEditor component flows', () => {
  it('automatically offers a usable static preview when WebGL is unavailable', async () => {
    render(
      <AvatarEditor
        value={BASE_APPEARANCE}
        onSave={async (next) => next}
        onCancel={() => {}}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('avatar-static-preview')).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: /edit avatar/i })).toBeInTheDocument();
  });

  it('renders tabs, visibility copy, poses, and supports Skins, Clothes, Hair and Body editing', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async (next: AvatarAppearance) => next);
    const onCancel = vi.fn();

    render(
      <AvatarEditor
        value={BASE_APPEARANCE}
        onSave={onSave}
        onCancel={onCancel}
        previewMode="static"
      />,
    );

    expect(screen.getByRole('heading', { name: /edit avatar/i })).toBeInTheDocument();
    expect(screen.getByText(/people in rooms you join see this outfit/i)).toBeInTheDocument();

    expect(screen.getByTestId('avatar-static-preview')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /standing/i })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: /sitting/i }));
    expect(screen.getByRole('radio', { name: /sitting/i })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: /^walk$/i }));
    expect(screen.getByRole('radio', { name: /^walk$/i })).toBeChecked();

    expect(screen.getByRole('tab', { name: 'Skins' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('radio', { name: /academy uniform/i }));
    await user.click(screen.getByRole('radio', { name: /skirt and bow/i }));
    await user.click(screen.getByRole('radio', { name: /wine/i }));

    await user.click(screen.getByRole('radio', { name: /astronaut/i }));
    await user.click(screen.getByRole('tab', { name: 'Clothes' }));
    expect(screen.getByRole('checkbox', { name: 'Beanie' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Headphones' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Backpack' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Glasses' })).toBeEnabled();
    expect(screen.getByText(/helmet and life-support pack/i)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Skins' }));
    await user.click(screen.getByRole('radio', { name: /my clothes/i }));
    await user.click(screen.getByRole('tab', { name: 'Clothes' }));
    expect(screen.getByRole('radio', { name: 'Sweater' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Beanie' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Beanie' })).toBeChecked();

    await user.click(screen.getByRole('tab', { name: 'Hair' }));
    await user.click(screen.getByRole('radio', { name: 'Wolf cut' }));
    const hairColorGroup = screen.getByRole('group', { name: /^hair colour/i });
    await user.click(within(hairColorGroup).getByRole('radio', { name: 'Violet' }));
    const dyedTipsGroup = screen.getByRole('group', { name: /^dyed tips/i });
    await user.click(within(dyedTipsGroup).getByRole('radio', { name: 'Mint' }));

    await user.click(screen.getByRole('tab', { name: 'Body' }));
    await user.click(screen.getByRole('radio', { name: 'Tone 5' }));
    await user.click(screen.getByRole('radio', { name: 'Freckles' }));
    await user.click(screen.getByRole('radio', { name: 'Broad' }));

    await user.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const saved = onSave.mock.calls[0][0];
    expect(saved).toEqual(
      expect.objectContaining({
        skin: 5,
        face: 'B',
        body: 'Broad',
        hair: 'Wolf',
        hairColor: 'hair_violet',
        tips: 'hair_mint',
        top: 'Sweater',
        topColor: 'rust',
        bottom: 'Trousers',
        bottomColor: 'charcoal',
        shoes: 'shoe_grey',
        packColor: 'forest',
        hatColor: 'beanie',
      }),
    );
    expect(saved.set).toBeUndefined();
  });

  it('handles dirty draft, Cancel, Escape, failed Save with retry, double Save, and preserves last confirmed look', async () => {
    const user = userEvent.setup();
    const firstSave = deferred<AvatarAppearance>();
    const secondSave = deferred<AvatarAppearance>();
    const onSave = vi
      .fn<(next: AvatarAppearance) => Promise<AvatarAppearance>>()
      .mockImplementationOnce(() => firstSave.promise)
      .mockImplementationOnce(() => secondSave.promise);
    const onCancel = vi.fn();

    render(
      <AvatarEditor
        value={BASE_APPEARANCE}
        onSave={onSave}
        onCancel={onCancel}
        previewMode="static"
      />,
    );

    await user.click(screen.getByRole('radio', { name: /cat onesie/i }));
    expect(screen.getByRole('radio', { name: /cat onesie/i })).toBeChecked();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /my clothes/i })).toBeChecked();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /raincoat/i }));
    expect(screen.getByRole('radio', { name: /raincoat/i })).toBeChecked();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('radio', { name: /my clothes/i })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: /scholar/i }));
    const saveButton = screen.getByRole('button', { name: /^save$/i });
    await user.click(saveButton);
    await user.click(saveButton);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(saveButton).toBeDisabled();

    await act(async () => {
      firstSave.reject(new Error('Network unavailable'));
    });

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.getByRole('radio', { name: /scholar/i })).toBeChecked();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /^save$/i }));
    expect(onSave).toHaveBeenCalledTimes(2);
    const confirmed: AvatarAppearance = {
      ...BASE_APPEARANCE,
      set: 'Scholar',
      way: 0,
      cut: 0,
    };
    await act(async () => {
      secondSave.resolve(confirmed);
    });

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /scholar/i })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: /winter walk/i }));
    expect(screen.getByRole('radio', { name: /winter walk/i })).toBeChecked();
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(screen.getByRole('radio', { name: /scholar/i })).toBeChecked();
  });

  it('guards stale async pack loads, reports current pack failures, supports poses/turns, falls back on context loss, and disposes on unmount', async () => {
    const user = userEvent.setup();
    const slowAoDai = deferred<boolean>();
    const fastCat = deferred<boolean>();
    const failedWinter = deferred<boolean>();
    const dispose = vi.fn();
    const setPose = vi.fn<(pose: AvatarPose) => void>();
    const turnBy = vi.fn<(radians: number) => void>();
    const resetView = vi.fn();
    let capturedContextLost: (() => void) | null = null;
    let capturedAssetBase = '';

    const applyAppearance = vi.fn(async (next: AvatarAppearance) => {
      if (next.set === 'AoDai') return slowAoDai.promise;
      if (next.set === 'Cat') return fastCat.promise;
      if (next.set === 'Winter') return failedWinter.promise;
      return true;
    });

    const controller: AvatarStageController = {
      applyAppearance,
      setPose,
      turnBy,
      resetView,
      dispose,
    };

    const createStage: AvatarStageFactory = vi.fn(async (opts) => {
      capturedAssetBase = opts.assetBase;
      capturedContextLost = opts.onContextLost;
      return controller;
    });

    const { unmount } = render(
      <AvatarEditor
        value={BASE_APPEARANCE}
        onSave={async (next) => next}
        onCancel={() => {}}
        createStage={createStage}
      />,
    );

    await waitFor(() => expect(createStage).toHaveBeenCalledTimes(1));
    expect(capturedAssetBase).toBe('/hall/');

    await user.click(screen.getByRole('radio', { name: /sitting/i }));
    expect(setPose).toHaveBeenCalledWith('sit');
    await user.click(screen.getByRole('radio', { name: /^walk$/i }));
    expect(setPose).toHaveBeenCalledWith('walk');
    await user.click(screen.getByRole('button', { name: /turn left/i }));
    expect(turnBy).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /reset view/i }));
    expect(resetView).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('radio', { name: /áo dài/i }));
    await user.click(screen.getByRole('radio', { name: /cat onesie/i }));

    await act(async () => {
      fastCat.resolve(true);
    });
    expect(screen.getByRole('radio', { name: /cat onesie/i })).toBeChecked();

    // Late failure of stale AoDai must be ignored completely
    await act(async () => {
      slowAoDai.resolve(false);
    });
    expect(screen.getByRole('radio', { name: /cat onesie/i })).toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Current pack load failure surfaces an accessible alert
    await user.click(screen.getByRole('radio', { name: /winter walk/i }));
    await act(async () => {
      failedWinter.resolve(false);
    });
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());

    // WebGL context loss falls back cleanly to static 2D preview and disposes lost stage
    await act(async () => {
      capturedContextLost?.();
    });
    expect(screen.getByTestId('avatar-static-preview')).toBeInTheDocument();
    expect(dispose).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('disposes a late-resolving stage and ignores late onSave after unmount', async () => {
    const user = userEvent.setup();
    const pendingStage = deferred<AvatarStageController>();
    const pendingSave = deferred<AvatarAppearance>();
    const dispose = vi.fn();

    const createStage: AvatarStageFactory = vi.fn(() => pendingStage.promise);
    const onSave = vi.fn(() => pendingSave.promise);

    const { unmount } = render(
      <AvatarEditor
        value={BASE_APPEARANCE}
        onSave={onSave}
        onCancel={() => {}}
        createStage={createStage}
      />,
    );

    await user.click(screen.getByRole('radio', { name: /gardener/i }));
    await user.click(screen.getByRole('button', { name: /^save$/i }));
    expect(onSave).toHaveBeenCalledTimes(1);

    unmount();

    await act(async () => {
      pendingStage.resolve({
        applyAppearance: async () => true,
        setPose: () => {},
        turnBy: () => {},
        resetView: () => {},
        dispose,
      });
      pendingSave.resolve({ ...BASE_APPEARANCE, set: 'Gardener', way: 0, cut: 0 });
    });

    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('keeps sticky action controls and bottom scroll padding for keyboard focus visibility', () => {
    render(
      <AvatarEditor
        value={BASE_APPEARANCE}
        onSave={async (next) => next}
        onCancel={() => {}}
        previewMode="static"
      />,
    );

    const scrollRegion = screen.getByTestId('avatar-editor-scroll');
    const footer = screen.getByTestId('avatar-editor-actions');

    expect(scrollRegion.className).toMatch(/scroll-pb-/);
    expect(footer.className).toMatch(/sticky/);
    expect(footer.className).toMatch(/bottom-0/);

    const saveBtn = screen.getByRole('button', { name: /^save$/i });
    const cancelBtn = screen.getByRole('button', { name: /^cancel$/i });
    expect(within(footer).getByRole('button', { name: /^save$/i })).toBe(saveBtn);
    expect(within(footer).getByRole('button', { name: /^cancel$/i })).toBe(cancelBtn);
  });
});
