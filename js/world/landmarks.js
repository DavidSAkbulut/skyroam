/* global Cesium */
// Great suspension bridges, built from their real ends, span, tower and deck heights. The map data only has
// them as flat lines, and a Bosphorus without its bridges is not the Bosphorus.
import { KIND, Mesh } from './mesh.js';

// ends of the main span at the towers [lat, lon]; tower and deck heights above the water, side spans and deck width in metres
const BRIDGES = [
  { a: [41.04807, 29.02893], b: [41.04307, 29.04002], tower: 165, deck: 64, side: 240, width: 33 },   // 15 July Martyrs (Bosphorus)
  { a: [41.09337, 29.05509], b: [41.08907, 29.06741], tower: 105, deck: 64, side: 210, width: 39 },   // Fatih Sultan Mehmet
  { a: [41.20645, 29.10346], b: [41.19927, 29.11995], tower: 322, deck: 66, side: 370, width: 58 },   // Yavuz Sultan Selim
  { a: [40.34880, 26.62620], b: [40.33280, 26.64520], tower: 318, deck: 74, side: 770, width: 45 },   // 1915 Çanakkale
  { a: [37.81433, -122.47780], b: [37.82540, -122.47930], tower: 227, deck: 72, side: 343, width: 27 }, // Golden Gate
];
const D2R = Math.PI / 180, R = 6378137;

function buildBridge(b) {
  const m = new Mesh(), cos = Math.cos(b.a[0] * D2R), S = KIND.STEEL;
  const ex = (b.b[1] - b.a[1]) * D2R * R * cos, ey = (b.b[0] - b.a[0]) * D2R * R, len = Math.hypot(ex, ey);
  const f = [ex / len, ey / len], s = [f[1], -f[0]], w = b.width / 2;
  const at = (along, side, z) => [f[0] * along + s[0] * side, f[1] * along + s[1] * side, z];
  const deckZ = t => b.deck + 5 * (1 - (2 * t - 1) ** 2);
  const N = 36;
  for (let i = 0; i < N; i++) m.beam(at((len * i) / N, 0, deckZ(i / N)), at((len * (i + 1)) / N, 0, deckZ((i + 1) / N)), b.width, 3.2, 0.5, S);
  for (const [from, to] of [[0, -b.side], [len, len + b.side]]) m.beam(at(from, 0, b.deck), at(to, 0, b.deck - 2), b.width, 3.2, 0.5, S);
  for (const along of [0, len]) {
    for (const k of [-1, 1]) m.beam(at(along, k * w, -4), at(along, k * w * 0.92, b.tower), 6.5, 6.5, 0.5, S);
    for (const z of [b.deck - 5, b.deck + (b.tower - b.deck) * 0.5, b.tower - 4]) m.beam(at(along, -w, z), at(along, w, z), 5, 5, 0.5, S);
  }
  const sag = t => deckZ(0.5) + 4 + (b.tower - deckZ(0.5) - 4) * (2 * t - 1) ** 2;
  for (const k of [-0.94, 0.94]) {
    for (let i = 0; i < N * 2; i++) {
      const t0 = i / (N * 2), t1 = (i + 1) / (N * 2);
      m.beam(at(len * t0, k * w, sag(t0)), at(len * t1, k * w, sag(t1)), 1.1, 1.1, 0.5, S);
      if (i) m.beam(at(len * t0, k * w, deckZ(t0)), at(len * t0, k * w, sag(t0)), 0.28, 0.28, 0.5, S);
    }
    m.beam(at(0, k * w, b.tower), at(-b.side, k * w, b.deck), 1.1, 1.1, 0.5, S);
    m.beam(at(len, k * w, b.tower), at(len + b.side, k * w, b.deck), 1.1, 1.1, 0.5, S);
  }
  return m.toGlb();
}

export class Landmarks {
  constructor(scene, shader) { this.scene = scene; this.shader = shader; this.items = BRIDGES.map(b => ({ b, state: 'idle' })); this._tick = 0; }

  update(lon, lat) {
    if ((this._tick++ % 60) !== 0) return;
    for (const it of this.items) {
      const near = Math.hypot(lat - it.b.a[0], (lon - it.b.a[1]) * Math.cos(lat * D2R)) * 111 < 40;
      if (near && it.state === 'idle') this._load(it);
      else if (!near && it.model) { this.scene.primitives.remove(it.model); it.model = null; it.state = 'idle'; }
    }
  }

  async _load(it) {
    it.state = 'loading';
    try {
      const model = await Cesium.Model.fromGltfAsync({
        gltf: buildBridge(it.b), basePath: `bridges/${it.b.a.join('_')}/`, upAxis: Cesium.Axis.Z, forwardAxis: Cesium.Axis.X, customShader: this.shader, enablePick: false,
        modelMatrix: Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(it.b.a[1], it.b.a[0])), environmentMapOptions: { enabled: false },
      });
      it.model = this.scene.primitives.add(model); it.state = 'ready';
    } catch (e) { console.warn('Bridge failed', e); it.state = 'failed'; }
  }
}
