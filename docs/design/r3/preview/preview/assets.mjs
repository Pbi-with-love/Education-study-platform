// node assets.mjs : markdown table of every shipped mesh: triangles near and far, copies, and the compressed KB its geometry adds to the file (near plus far).
import { readdirSync, statSync } from 'node:fs'; import { NodeIO, Logger } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { cloneDocument, prune } from '@gltf-transform/functions'; import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const tris = m => m.listPrimitives().reduce((a, p) => a + p.getIndices().getCount() / 3, 0), base = n => n.replace(/\.\d+$/, '');
for (const f of ['hall', 'avatar']) {
  const doc = (await io.read(new URL(`../glb/${f}.glb`, import.meta.url).pathname)).setLogger(new Logger(Logger.Verbosity.ERROR)), rows = {};
  for (const n of doc.getRoot().listNodes()) { const m = n.getMesh(); if (!m || /_Ref$/.test(n.getName())) continue; const k = base(n.getName()), r = rows[k] ??= { n: 0, tris: tris(m), mesh: m.getName() }; r.n++; }
  const alone = async mesh => { // the file with one mesh and nothing else
    const d = cloneDocument(doc).setLogger(new Logger(Logger.Verbosity.ERROR)); for (const m of d.getRoot().listMeshes()) if (m.getName() !== mesh) m.dispose(); for (const t of d.getRoot().listTextures()) t.dispose(); for (const a of d.getRoot().listAnimations()) { for (const c of [...a.listChannels(), ...a.listSamplers()]) c.dispose(); a.dispose(); }
    await d.transform(prune({ keepLeaves: true })); return (await io.writeBinary(d)).byteLength; };
  const empty = await alone('none'); for (const r of Object.values(rows)) r.bytes = await alone(r.mesh) - empty;
  console.log(`\n**${f}.glb**\n\n| Asset | Triangles | Far version | Copies | KB |\n|---|---:|---:|---:|---:|`);
  for (const [k, r] of Object.entries(rows).sort()) if (!k.endsWith('_Far')) { const far = rows[k + '_Far']; console.log(`| \`${k}\` | ${r.tris.toLocaleString('en')} | ${far ? far.tris.toLocaleString('en') : '–'} | ${r.n} | ${((r.bytes + (far?.bytes ?? 0)) / 1024).toFixed(1)} |`); }
}
const G = new URL('../glb/', import.meta.url).pathname; console.log('\n**Skins and extra hair, one file each, loaded when worn**\n\n| File | KB | Triangles near / far |\n|---|---:|---|');
for (const f of readdirSync(G).filter(f => /^(skin|hair)_/.test(f)).sort()) {
  const t = Object.fromEntries((await io.read(G + f)).getRoot().listNodes().filter(n => n.getMesh()).map(n => [n.getName(), tris(n.getMesh())]));
  console.log(`| \`${f}\` | ${(statSync(G + f).size / 1024).toFixed(0)} | ${Object.keys(t).filter(k => !k.endsWith('_Far')).sort().map(k => `${k.replace(/^Avatar_(Skin|Hair)_/, '')} ${t[k].toLocaleString('en')} / ${t[k + '_Far']?.toLocaleString('en') ?? '–'}`).join(', ')} |`);
}
