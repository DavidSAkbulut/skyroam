/* global Cesium */
// 3D cities for everyone, without a token: building tiles are loaded around the aircraft, nearest first,
// in two levels of detail, and dropped again once they are far behind.
import { createFacadeShader } from './facade.js';
import { WorkerPool } from './worker-pool.js';

const SOURCE = 'https://tiles.openfreemap.org/planet';
const Z = 14, D2R = Math.PI / 180;
const CREDIT = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © OpenMapTiles, data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';

/** have: what is stored for the tile. An empty far version says nothing about the detailed one. */
export function needsLoad(have, detail, now) {
  if (!have) return true;
  if (have.retryAt) return have.retryAt < now;
  return detail && !have.detail;
}

export class Buildings {
  /** imageryUrl: the {z}/{y}/{x} satellite tiles the ground uses, so roofs match it. */
  constructor(scene, imageryUrl) {
    this.scene = scene;
    this.imageryUrl = imageryUrl;
    this.shader = createFacadeShader();
    this.tiles = new Map();   // "x/y" → { model, detail, empty, retryAt }
    this.loading = new Map();
    this.radius = 6500;       // metres
    this.detailRadius = 2600;
    this.enabled = true;
    this.tilesUrl = null;
    this._pool = new WorkerPool(new URL('./buildings-worker.js', import.meta.url), 2);
    this._tick = 0;
    this._ready = this._findTiles();
  }

  async _findTiles(wait = 4000) {
    try {
      const r = await fetch(SOURCE);
      if (!r.ok) throw new Error(r.status);
      this.tilesUrl = (await r.json()).tiles[0];
      this.scene.frameState.creditDisplay.addStaticCredit(new Cesium.Credit(CREDIT));
    } catch (e) { console.warn('3D buildings unavailable, trying again', e); setTimeout(() => this._findTiles(Math.min(60000, wait * 2)), wait); }
  }

  get busy() { return this.loading.size; }

  /** Call every frame; does its work a few times a second. v: metres per second, hdg: radians. */
  update(lonDeg, latDeg, agl = 0, v = 0, hdg = 0) {
    if (!this.tilesUrl || (this._tick++ % 15) !== 0) return;
    const reach = this.enabled && agl < 9000 ? this.radius : 0;
    // look a little ahead of the aircraft
    const lead = Math.min(2200, v * 9), la = latDeg + (Math.cos(hdg) * lead) / 111320, lo = lonDeg + (Math.sin(hdg) * lead) / (111320 * Math.cos(latDeg * D2R));
    const n = 2 ** Z, fx = ((lo + 180) / 360) * n, fy = ((1 - Math.asinh(Math.tan(la * D2R)) / Math.PI) / 2) * n;
    const size = (40075016 * Math.cos(la * D2R)) / n, span = Math.ceil(reach / size), want = [];
    for (let dy = -span; dy <= span; dy++) for (let dx = -span; dx <= span; dx++) {
      const x = Math.floor(fx) + dx, y = Math.floor(fy) + dy, dist = Math.hypot(x + 0.5 - fx, y + 0.5 - fy) * size;
      if (dist < reach) want.push({ key: `${x}/${y}`, x, y, dist, detail: dist < this.detailRadius });
    }
    this._drop(fx, fy, size, reach);
    const now = performance.now();
    want.sort((a, b) => a.dist - b.dist);
    for (const t of want) {
      if (this.loading.size >= 3) break;
      const have = this.tiles.get(t.key);
      if (this.loading.has(t.key) || !needsLoad(have, t.detail, now)) continue;
      this._load(t);
    }
  }

  _drop(fx, fy, size, reach) {
    for (const [key, t] of this.tiles) {
      const [x, y] = key.split('/').map(Number);
      if (Math.hypot(x + 0.5 - fx, y + 0.5 - fy) * size <= reach * 1.35 + (reach ? size : 0)) continue;
      if (t.model) this.scene.primitives.remove(t.model);
      if (t.old) this.scene.primitives.remove(t.old);
      this.tiles.delete(key);
    }
  }

  async _load(t) {
    const job = {};
    this.loading.set(t.key, job);
    try {
      const r = await this._pool.run({ x: t.x, y: t.y, z: Z, tilesUrl: this.tilesUrl, imageryUrl: this.imageryUrl, detail: t.detail });
      const old = this.tiles.get(t.key);
      if (r.empty) { this.tiles.set(t.key, { ...old, empty: true, detail: t.detail, retryAt: 0 }); return; }
      const model = await Cesium.Model.fromGltfAsync({
        gltf: r.glb, basePath: `buildings/${t.key}/${t.detail ? 1 : 0}/`, upAxis: Cesium.Axis.Z, forwardAxis: Cesium.Axis.X, customShader: this.shader, enablePick: false,
        modelMatrix: Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(r.west, r.north)),
        environmentMapOptions: { enabled: false }, shadows: Cesium.ShadowMode.ENABLED,
      });
      this.scene.primitives.add(model);
      const now = { model, detail: t.detail, count: r.count, vertices: r.vertices, old: old?.model };
      this.tiles.set(t.key, now);
      // swap only once the finer tile can be drawn
      if (old?.model) { const done = () => { this.scene.primitives.remove(old.model); now.old = null; }; if (model.ready) done(); else model.readyEvent.addEventListener(done); }
    } catch (e) {
      console.warn('Building tile failed', t.key, e);
      this.tiles.set(t.key, { ...this.tiles.get(t.key), retryAt: performance.now() + 20000 });
    } finally { this.loading.delete(t.key); }
  }
}
