import { readFileSync } from 'node:fs';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAvatarFactory } from '../../src/features/hall/avatarLoader';
import type { LoadedHallWorld } from '../../src/features/hall/worldLoader';
import { AvatarEditor, DEFAULT_APPEARANCE, type AvatarAppearance } from '../../src/features/hall-avatar';
import { computeTipsMultiplier, resolveDressPlan } from '../../src/features/hall-avatar/rules';

const net = vi.hoisted(() => ({
  requested: [] as string[],
  load: (_file: string): Promise<unknown> => Promise.reject(new Error('not set')),
}));

vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    setMeshoptDecoder() {
      return this;
    }
    loadAsync(url: string) {
      const file = url.split('/').pop()!;
      net.requested.push(file);
      return net.load(file);
    }
  },
}));

const palette = JSON.parse(readFileSync('public/hall/palette.json', 'utf8')) as Record<string, number>;

const BASE = [
  'Head', 'Face_A', 'Hands', 'Shoes', 'Top_Sweater', 'Bottom_Trousers', 'Acc_Glasses', 'Acc_Beanie',
  'Hair_Curly', 'Hair_Curly_Hat', 'Hair_Bob', 'Hair_Bob_Hat',
];
const PACKS: Record<string, string[]> = {
  'avatar.glb': BASE,
  'hair_Afro.glb': ['Hair_Afro', 'Hair_Afro_Hat', 'Hair_Afro_Hood'],
  'skin_AoDai.glb': ['Skin_AoDai'],
  'skin_Gardener.glb': ['Skin_Gardener'],
};
// Each part is one triangle whose x coordinate names it, so a merged mesh tells what it draws.
const NAMES = Object.values(PACKS)
  .flat()
  .flatMap((n) => [`Avatar_${n}`, `Avatar_${n}_Far`]);

function uvOf(part: string): [number, number] {
  const cell = palette[/Hair_/.test(part) ? 'hair_black' : 'skin1'];
  // 12 px into the 16 px swatch: the tip end of the hair gradient
  return [((cell % 32) * 16 + 12) / 512, (384 + Math.floor(cell / 32) * 16 + 8) / 512];
}

function gltfFor(file: string) {
  const scene = new THREE.Group();
  const rig = new THREE.Group();
  rig.name = 'Avatar_Rig';
  const bone = new THREE.Bone();
  bone.name = 'root';
  rig.add(bone);
  scene.add(rig);
  const geometries: THREE.BufferGeometry[] = [];
  for (const name of PACKS[file].flatMap((n) => [`Avatar_${n}`, `Avatar_${n}_Far`])) {
    const x = NAMES.indexOf(name) + 1;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x, 0, 0, x, 1, 0, x, 0, 1], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([...uvOf(name), ...uvOf(name), ...uvOf(name)], 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(9).fill(1), 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(12).fill(0), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    g.setIndex([0, 1, 2]);
    g.dispose = vi.fn(g.dispose.bind(g));
    geometries.push(g);
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial());
    mesh.name = name;
    mesh.bind(new THREE.Skeleton([bone]));
    rig.add(mesh);
  }
  return { scene, animations: [new THREE.AnimationClip('Avatar_Stand', 1, [])], geometries };
}

function drawn(geometry: THREE.BufferGeometry): string[] {
  const pos = geometry.attributes.position;
  return Array.from({ length: pos.count / 3 }, (_, i) => NAMES[Math.round(pos.getX(i * 3)) - 1]);
}

function colourOf(geometry: THREE.BufferGeometry, part: string): number[] {
  const i = drawn(geometry).indexOf(part) * 3;
  return [0, 1, 2].map((c) => geometry.attributes.color.getComponent(i, c));
}

function cellAt(geometry: THREE.BufferGeometry, part: string): number {
  const i = drawn(geometry).indexOf(part) * 3;
  const uv = geometry.attributes.uv;
  return Math.floor((uv.getY(i) * 512 - 384) / 16) * 32 + Math.floor(uv.getX(i) * 32);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const world = { palette: new THREE.MeshStandardMaterial(), probeAt: (_x: number, _z: number, _y: number, out: THREE.Vector3) => out.set(1, 1, 1) } as unknown as LoadedHallWorld;
const served: Record<string, ReturnType<typeof gltfFor>> = {};
const serve = async (file: string) => (served[file] = gltfFor(file));

const PLAIN: AvatarAppearance = {
  skin: 2, face: 'A', hair: 'Curly', hairColor: 'hair_black',
  top: 'Sweater', topColor: 'rust', bottom: 'Trousers', bottomColor: 'charcoal', acc: [],
};
const DRESSED: AvatarAppearance = {
  ...PLAIN, hair: 'Afro', tips: 'hair_rose', set: 'AoDai', way: 1, acc: ['Beanie', 'Glasses'],
};

beforeEach(() => {
  net.requested = [];
  net.load = serve;
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => palette })));
});

describe('088D1C the saved look in the hall', () => {
  it('returns the near look at once, then draws the outfit, hair pack and tips', async () => {
    const factory = await loadAvatarFactory(world, '/hall/');
    const avatar = factory.createAvatar(DRESSED);
    const near = drawn(avatar.mesh.geometry);
    expect(near).toContain('Avatar_Top_Sweater');
    expect(near).toContain('Avatar_Hair_Curly_Hat'); // Afro stands in as Curly, under the beanie
    expect(near.some((n) => /Skin_|Afro/.test(n))).toBe(false);

    await settle();
    const plan = resolveDressPlan(DRESSED);
    expect(drawn(avatar.mesh.geometry).sort()).toEqual([...plan.parts].sort());
    expect(drawn(avatar.mesh.geometry)).not.toContain('Avatar_Top_Sweater');
    expect(cellAt(avatar.mesh.geometry, 'Avatar_Head')).toBe(palette.skin2);
    const tint = computeTipsMultiplier(DRESSED)!;
    colourOf(avatar.mesh.geometry, 'Avatar_Hair_Afro_Hat').forEach((v, i) => expect(v).toBeCloseTo(tint[i], 4));
    expect(colourOf(avatar.mesh.geometry, 'Avatar_Head')).toEqual([1, 1, 1]);
    expect((avatar.mesh.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);

    // pose, light and the far version still work on the swapped mesh
    avatar.play('Stand', { fade: 0 });
    avatar.light();
    avatar.lod(false);
    expect(drawn(avatar.mesh.geometry).sort()).toEqual(plan.parts.map((p) => `${p}_Far`).sort());
    avatar.lod(true);
    expect(drawn(avatar.mesh.geometry)).toContain('Avatar_Skin_AoDai');
  });

  it('keeps the far version chosen before the swap, and paints gloves on the hands', async () => {
    const factory = await loadAvatarFactory(world, '/hall/');
    const avatar = factory.createAvatar({ ...PLAIN, set: 'Gardener' });
    avatar.lod(false);
    await settle();
    expect(drawn(avatar.mesh.geometry)).toContain('Avatar_Skin_Gardener_Far');
    expect(cellAt(avatar.mesh.geometry, 'Avatar_Hands_Far')).toBe(palette.glove);
    expect(cellAt(avatar.mesh.geometry, 'Avatar_Head_Far')).toBe(palette.skin2);
  });

  it('loads a pack only when a look needs it, and each file once per factory', async () => {
    const factory = await loadAvatarFactory(world, '/hall/');
    factory.createAvatar(PLAIN);
    await settle();
    expect(net.requested).toEqual(['avatar.glb']);

    factory.createAvatar(DRESSED);
    factory.createAvatar(DRESSED);
    await settle();
    expect(net.requested.sort()).toEqual(['avatar.glb', 'hair_Afro.glb', 'skin_AoDai.glb']);
    const later = factory.createAvatar(DRESSED);
    expect(drawn(later.mesh.geometry)).toContain('Avatar_Skin_AoDai'); // already here: no near look
    expect(net.requested).toHaveLength(3);
  });

  it('keeps the near look when a pack fails, without retrying it', async () => {
    net.load = async (file) => {
      if (file === 'hair_Afro.glb') throw new Error('offline');
      return serve(file);
    };
    const factory = await loadAvatarFactory(world, '/hall/');
    const avatar = factory.createAvatar(DRESSED);
    const before = avatar.mesh.geometry;
    await settle();
    expect(avatar.mesh.geometry).toBe(before);
    expect(drawn(before)).toContain('Avatar_Top_Sweater');
    factory.createAvatar(DRESSED);
    await settle();
    expect(net.requested.filter((f) => f === 'hair_Afro.glb')).toHaveLength(1);
  });

  it('changes nothing when a pack arrives after the avatar or the factory is disposed, and releases it', async () => {
    const gate = deferred<void>();
    net.load = async (file) => {
      if (file !== 'avatar.glb') await gate.promise;
      return serve(file);
    };
    const factory = await loadAvatarFactory(world, '/hall/');
    const gone = factory.createAvatar(DRESSED);
    const before = gone.mesh.geometry;
    gone.dispose();
    const alive = factory.createAvatar(DRESSED);
    const aliveBefore = alive.mesh.geometry;
    factory.dispose();
    gate.resolve();
    await settle();
    expect(gone.mesh.geometry).toBe(before);
    expect(alive.mesh.geometry).toBe(aliveBefore);
    for (const file of ['avatar.glb', 'hair_Afro.glb', 'skin_AoDai.glb']) {
      for (const g of served[file].geometries) expect(g.dispose).toHaveBeenCalled();
    }
  });

  it('starts the downloads before the world is ready and builds after it', async () => {
    const gate = deferred<LoadedHallWorld>();
    let factory: Awaited<ReturnType<typeof loadAvatarFactory>> | undefined;
    const loading = loadAvatarFactory(gate.promise, '/hall/').then((f) => (factory = f));
    await settle();
    expect(net.requested).toEqual(['avatar.glb']);
    expect(fetch).toHaveBeenCalledWith('/hall/palette.json', expect.anything());
    expect(factory).toBeUndefined();
    gate.resolve(world);
    await loading;
    expect(drawn(factory!.createAvatar(PLAIN).mesh.geometry)).toContain('Avatar_Top_Sweater');
  });

  it('releases the avatar file when the promised world fails', async () => {
    const gate = deferred<LoadedHallWorld>();
    const loading = loadAvatarFactory(gate.promise, '/hall/');
    gate.reject(new Error('no world'));
    await expect(loading).rejects.toThrow('no world');
    await settle();
    for (const g of served['avatar.glb'].geometries) expect(g.dispose).toHaveBeenCalled();
  });

  it('shares the rules through an index that loads no three.js', async () => {
    let loaded = false;
    vi.resetModules();
    vi.doMock('three', async () => {
      loaded = true;
      return vi.importActual('three');
    });
    const index = await import('../../src/features/hall-avatar');
    expect(loaded).toBe(false);
    expect(typeof (index as Record<string, unknown>).resolveDressPlan).toBe('function');
    vi.doUnmock('three');
    vi.resetModules();
  });
});

describe('088D1C the editor keeps an unsaved draft', () => {
  const saved: AvatarAppearance = { ...DEFAULT_APPEARANCE, skin: 1 };
  const tone = (n: number) => screen.getByRole('radio', { name: `Tone ${n}` });

  async function open(onSave = vi.fn(async (next: AvatarAppearance) => next)) {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const ui = (value: AvatarAppearance) => (
      <AvatarEditor value={value} onSave={onSave} onCancel={onCancel} previewMode="static" />
    );
    const view = render(ui(saved));
    await user.click(screen.getByRole('tab', { name: /body/i }));
    const refresh = (skin: number) => act(() => view.rerender(ui({ ...saved, skin })));
    const cancel = () => user.click(screen.getByRole('button', { name: /cancel/i }));
    return { user, refresh, cancel, onSave };
  }

  it('takes a new value when nothing is unsaved', async () => {
    const { refresh } = await open();
    refresh(3);
    expect(tone(3)).toBeChecked();
  });

  it('keeps the draft over a refresh, and Cancel returns to the newest look', async () => {
    const { user, refresh, cancel } = await open();
    await user.click(tone(5));
    refresh(3);
    expect(tone(5)).toBeChecked();
    await cancel();
    expect(tone(3)).toBeChecked();
    refresh(4); // clean again, so it follows
    expect(tone(4)).toBeChecked();
  });

  it('keeps the draft after a failed save and the refresh that follows it', async () => {
    const onSave = vi.fn(async (): Promise<AvatarAppearance> => {
      throw new Error('conflict');
    });
    const { user, refresh, cancel } = await open(onSave);
    await user.click(tone(5));
    await user.click(screen.getByRole('button', { name: /save/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('alert')).toHaveTextContent('conflict');
    refresh(2);
    expect(tone(5)).toBeChecked();
    await cancel();
    expect(tone(2)).toBeChecked();
  });
});
