// node --test "tests/*.test.mjs"   (no dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleHeight, tileLat, tileLon, waterLevelAt, waterLevels, TILE_PX } from '../js/world/elevation.js';
import { levelRunways, runwayProfile } from '../js/world/runways.js';
import { readTile } from '../js/world/mvt.js';
import { KIND, Mesh } from '../js/world/mesh.js';
import { readPng } from '../js/world/png.js';
import { WorkerPool } from '../js/world/worker-pool.js';
import { needsLoad } from '../js/world/buildings.js';
import { deflateSync } from 'node:zlib';
import { Quality, PRESETS } from '../js/world/quality.js';

test('tile corners: the world tile spans the Mercator square', () => {
  assert.equal(tileLon(0, 0), -180); assert.equal(tileLon(1, 0), 180);
  assert.ok(Math.abs(tileLat(0, 0) - 85.0511) < 1e-3); assert.ok(Math.abs(tileLat(1, 1)) < 1e-9);
});

test('land below sea level is not water', () => {
  assert.equal(waterLevelAt(29, 41), 0);
  assert.ok(waterLevelAt(35.5, 31.5) < -400); assert.ok(waterLevelAt(4.76, 52.31) < 0);
});

test('heights are interpolated, and extrapolated half a pixel to the tile edge', () => {
  const h = Float32Array.from({ length: TILE_PX * TILE_PX }, (_, i) => i % TILE_PX);
  assert.ok(Math.abs(sampleHeight(h, 0.5, 0.5) - 127.5) < 1e-3);
  assert.ok(Math.abs(sampleHeight(h, 0, 0.5) + 0.5) < 1e-3); assert.ok(Math.abs(sampleHeight(h, 1, 0.5) - 255.5) < 1e-3);
});

test('a runway is level across and slopes evenly along', () => {
  const at = (e, n) => runwayProfile(3000, 0, 1, e, n, 100, 70);
  assert.deepEqual(at(0, 0), { out: 0, h: 100 }); assert.equal(at(60, 1500).h, 85); assert.equal(at(0, 9000).h, 70);
  assert.equal(at(330, 1500).out, 200);
});

test('levelRunways flattens the strip, keeps far land, and leaves its input alone', async () => {
  const airport = ['X', 'X', 'X', 'X', 'TR', 41, 29, 50, [['18', 41.01, 29, 50, '36', 40.99, 29, 50, 2200, 45]]];
  globalThis.fetch = async () => ({ json: async () => ({ airports: [airport] }) });
  const S = 64, rough = Float32Array.from({ length: S * S }, (_, i) => (i * 37) % 90), copy = Float32Array.from(rough);
  const out = await levelRunways(rough, S, 28.95, 41.05, 29.05, 40.95);
  assert.equal(Math.round(out[32 * S + 32]), 50); assert.equal(out[0], rough[0]); assert.deepEqual(rough, copy);
});

test('vector tiles: layer, tags and ring are read', () => {
  const str = s => [s.length, ...Buffer.from(s)], field = (f, b) => [(f << 3) | 2, b.length, ...b];
  const feature = [...field(2, [0, 0]), 0x18, 3, ...field(4, [9, 0, 0, 26, 20, 0, 0, 20, 19, 0, 15])];
  const layer = [(1 << 3) | 2, ...str('building'), ...field(2, feature), (3 << 3) | 2, ...str('render_height'), ...field(4, [0x20, 12]), 0x28, 128, 32];
  const { building } = readTile(Uint8Array.from(field(3, layer)), ['building']);
  assert.equal(building.extent, 4096); assert.equal(building.features[0].tags.render_height, 12);
  assert.deepEqual(building.features[0].rings[0], [[0, 0], [10, 0], [10, 10], [0, 10]]);
  assert.deepEqual(readTile(Uint8Array.from(field(3, layer)), ['poi']), {});
});

test('mesh: a valid .glb with every index inside the vertex range', () => {
  const m = new Mesh(); m.dome(0, 0, 0, 10, 0.5, KIND.LEAD); m.tube(0, 0, 0, 20, 2, 1, 8, 0.5, KIND.STONE); m.beam([0, 0, 0], [0, 0, 9], 1, 1, 0, KIND.STEEL);
  const glb = m.toGlb(), dv = new DataView(glb.buffer);
  assert.equal(dv.getUint32(0, true), 0x46546c67); assert.equal(dv.getUint32(8, true), glb.length);
  assert.ok(Math.max(...m.idx) < m.n); assert.ok(m.data.slice(0, m.n * 10).every(Number.isFinite));
});

test('quality: picks from the card, steps down only after two slow spells, never when chosen by hand', () => {
  globalThis.matchMedia = () => ({ matches: false }); globalThis.document = { hidden: false };
  const gl = name => ({ getExtension: () => ({}), getParameter: () => name });
  assert.equal(new Quality('auto', gl('NVIDIA GeForce RTX 3060')).level, 'high'); assert.equal(new Quality('auto', gl('SwiftShader')).level, 'low');
  const slow = q => { let n = 0; for (let i = 0; i < 160; i++) if (q.measure(0.1)) n++; return n; };
  const auto = new Quality('auto', gl('NVIDIA')); assert.equal(slow(auto), 1); assert.equal(auto.level, 'medium');
  const fixed = new Quality('ultra', gl('NVIDIA')); assert.equal(slow(fixed), 0); assert.equal(fixed.preset, PRESETS.ultra);
});

test('the open sea next to low land stays at sea level', () => {
  assert.equal(waterLevelAt(35.03, 32.87), 0); assert.equal(waterLevelAt(4.15, 52.15), 0); assert.equal(waterLevelAt(42.6, 13.1), 0);
  assert.ok(waterLevelAt(4.48, 51.92) < 0);   // Rotterdam
  assert.equal(waterLevels(594, 384, 10), null); assert.ok(waterLevels(525, 336, 10).some(v => v < 0));
});

test('png: every filter type is undone exactly', async () => {
  const W = 7, H = 5, px = Uint8Array.from({ length: W * H * 3 }, (_, i) => (i * 73 + (i >> 2) * 19) & 255), row = W * 3, raw = [];
  const paeth = (a, b, c) => { const p = a + b - c, d = [a, b, c].map(v => Math.abs(p - v)); return d[0] <= d[1] && d[0] <= d[2] ? a : d[1] <= d[2] ? b : c; };
  for (let y = 0; y < H; y++) { raw.push(y); for (let i = 0; i < row; i++) {
    const a = i > 2 ? px[y * row + i - 3] : 0, b = y ? px[(y - 1) * row + i] : 0, c = i > 2 && y ? px[(y - 1) * row + i - 3] : 0;
    raw.push((px[y * row + i] - [0, a, b, (a + b) >> 1, paeth(a, b, c)][y]) & 255);
  } }
  const chunk = (name, body) => { const n = Buffer.alloc(4); n.writeUInt32BE(body.length); return Buffer.concat([n, Buffer.from(name), body, Buffer.alloc(4)]); };
  const head = Buffer.from([0, 0, 0, W, 0, 0, 0, H, 8, 2, 0, 0, 0]);
  const file = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
  const out = await readPng(Uint8Array.from(file).buffer);
  assert.equal(out.channels, 3); assert.deepEqual(out.data, px);
  assert.equal(await readPng(new ArrayBuffer(40)), null);
});

test('worker pool: a worker that cannot start refuses jobs instead of leaving them open', async () => {
  const made = [];
  globalThis.Worker = class { constructor() { made.push(this); } postMessage() {} terminate() {} };
  let dead = 0;
  const pool = new WorkerPool('x', 1, { retries: 1, retryDelay: 1, onDead: () => { dead++; } });
  const job = pool.run({}); made[0].onerror({ message: 'boom' });
  await assert.rejects(job, /boom/); await assert.rejects(pool.run({}), /no worker/);
  await new Promise(r => setTimeout(r, 20)); assert.equal(made.length, 2); assert.equal(dead, 0);
  made[1].onerror({}); assert.equal(dead, 1); assert.ok(pool.dead);
});

test('building tiles: an empty far version is still loaded in detail; failures wait', () => {
  assert.ok(needsLoad(undefined, false, 0)); assert.ok(needsLoad({ empty: true, detail: false }, true, 0));
  assert.ok(!needsLoad({ empty: true, detail: true }, true, 0)); assert.ok(!needsLoad({ detail: true }, false, 0));
  assert.ok(!needsLoad({ model: {}, retryAt: 50 }, true, 10)); assert.ok(needsLoad({ retryAt: 50 }, true, 60));
});
