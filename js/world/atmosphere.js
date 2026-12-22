/* global Cesium */
// The sky pass: volumetric clouds that match the weather, their shadows, haze, sun glare and colour grade.
import { CLOUDS_FS, FINISH_FS } from './atmosphere-glsl.js';
import { WorkerPool } from './worker-pool.js';

const PERIOD = 23040, R = 6378137; // the cloud pattern repeats after 23 km (all noise scales divide it)
// cloud base and depth above the ground, by weather kind; the overcast layers match weather.js
const LAYERS = { cloud: [1350, 1500], clear: [1700, 900], rain: [850, 1500], snow: [800, 1300], storm: [750, 3600], fog: [1200, 700] };

export class Atmosphere {
  constructor(scene) {
    this.scene = scene;
    this.v = {
      east: new Cesium.Cartesian3(1, 0, 0), north: new Cesium.Cartesian3(0, 1, 0), up: new Cesium.Cartesian3(0, 0, 1), sunLocal: new Cesium.Cartesian3(0, 0, 1),
      drift: new Cesium.Cartesian3(), sun: new Cesium.Cartesian3(1, 1, 1), ambient: new Cesium.Cartesian3(0.4, 0.4, 0.5), horizon: new Cesium.Cartesian3(0.7, 0.8, 0.9), zenith: new Cesium.Cartesian3(0.2, 0.4, 0.7),
      height: 500, base: 1500, top: 2800, cover: 0, thick: 0.02, steps: 56, frame: 0, hazeLength: 40000, dark: 0, hasClouds: 0, flare: 1, glass: 0, wet: 0, time: 0,
    };
    this.stages = [];
    this.volumetric = false;
    this._ground = 0;
    this._last = null;
    this._noise = null;
  }

  async loadNoise() {
    const pool = new WorkerPool(new URL('./noise-worker.js', import.meta.url), 1);
    const { pixels, size } = await pool.run({});
    pool.close();
    this._noise = new Cesium.Texture({
      context: this.scene.context, width: size, height: size,
      source: { width: size, height: size, arrayBufferView: pixels }, flipY: false,
      sampler: new Cesium.Sampler({ minificationFilter: Cesium.TextureMinificationFilter.LINEAR, magnificationFilter: Cesium.TextureMagnificationFilter.LINEAR }),
    });
  }

  /** q: { clouds: false | number of steps, cloudScale, flare } */
  async setQuality(q) {
    const turn = this._turn = (this._turn || 0) + 1;
    const finishes = q.finish && this.scene.context.webgl2;   // the shaders need WebGL 2
    if (finishes && !this._noise) {
      this._loading ||= this.loadNoise().finally(() => { this._loading = null; });
      await this._loading;
      if (turn !== this._turn) return;   // another preset was chosen meanwhile
    }
    for (const s of this.stages) this.scene.postProcessStages.remove(s);
    this.stages = [];
    this.volumetric = !!(q.clouds && finishes);
    this.v.steps = q.clouds || 0; this.v.hasClouds = q.clouds ? 1 : 0; this.v.flare = q.flare ? 1 : 0;
    const u = names => Object.fromEntries(names.map(n => [`u_${n}`, () => this.v[n]]));
    const common = { u_noise: () => this._noise, ...u(['east', 'north', 'up', 'sunLocal', 'drift', 'sun', 'ambient', 'horizon', 'zenith', 'height', 'base', 'top', 'cover', 'thick']) };
    const add = s => { this.stages.push(this.scene.postProcessStages.add(s)); };
    if (!finishes) return;
    const finish = new Cesium.PostProcessStage({
      name: 'skyroam_finish', fragmentShader: FINISH_FS,
      uniforms: { ...common, ...u(['hazeLength', 'dark', 'hasClouds', 'flare', 'glass', 'wet', 'time']), u_clouds: q.clouds ? 'skyroam_clouds' : () => this._noise },
    });
    if (!q.clouds) { add(finish); return; }
    const clouds = new Cesium.PostProcessStage({
      name: 'skyroam_clouds', fragmentShader: CLOUDS_FS, textureScale: q.cloudScale, uniforms: { ...common, ...u(['steps', 'frame']) },
      sampleMode: Cesium.PostProcessStageSampleMode.LINEAR,
    });
    add(new Cesium.PostProcessStageComposite({ name: 'skyroam_sky', stages: [clouds, finish], inputPreviousStageTexture: false }));
  }

  /** Per frame, after the camera is placed. wx: weather.now, wind: { e, n } m/s, light: lightFor(). */
  update(dt, light, wx, wind, ground) {
    const cam = this.scene.camera, v = this.v, c = cam.positionCartographic;
    const m = Cesium.Transforms.eastNorthUpToFixedFrame(cam.positionWC, Cesium.Ellipsoid.WGS84, this._m || (this._m = new Cesium.Matrix4()));
    Cesium.Cartesian3.fromElements(m[0], m[1], m[2], v.east); Cesium.Cartesian3.fromElements(m[4], m[5], m[6], v.north); Cesium.Cartesian3.fromElements(m[8], m[9], m[10], v.up);
    const s = this.scene.context.uniformState.sunDirectionWC;
    Cesium.Cartesian3.fromElements(Cesium.Cartesian3.dot(s, v.east), Cesium.Cartesian3.dot(s, v.north), Cesium.Cartesian3.dot(s, v.up), v.sunLocal);
    // the cloud field stays put over the ground while the camera moves, and drifts with the wind
    if (this._last) {
      const de = (c.longitude - this._last.lon) * Math.cos(c.latitude) * R, dn = (c.latitude - this._last.lat) * R;
      if (Math.hypot(de, dn) < 5000) { v.drift.x += de - wind.e * dt; v.drift.y += dn - wind.n * dt; }
      v.drift.x = ((v.drift.x % PERIOD) + PERIOD) % PERIOD; v.drift.y = ((v.drift.y % PERIOD) + PERIOD) % PERIOD;
      v.drift.z = (v.drift.z + dt * 3) % 640;
    }
    this._last = { lon: c.longitude, lat: c.latitude };
    // the layer follows the height of the land slowly, so it never jumps over a hill
    if (Number.isFinite(ground)) this._ground += (ground - this._ground) * (Math.abs(ground - this._ground) > 2500 ? 1 : Math.min(1, dt * 0.05));
    const [base, depth] = LAYERS[wx.kind] || LAYERS.cloud;
    v.base = this._ground + base; v.top = v.base + depth;
    const cover = wx.live ? (wx.cloud >= 0.85 ? 0.8 + (wx.cloud - 0.85) * 1.2 : 0.18 + wx.cloud * 0.62) : 0;
    v.cover += ((wx.cloud < 0.03 ? 0 : cover) - v.cover) * Math.min(1, dt * 0.8 + (this._started ? 0 : 1));
    this._started = true;
    v.thick = wx.kind === 'storm' ? 0.04 : 0.022;
    v.height = c.height;
    v.hazeLength = Math.max(260, Math.min(70000, (wx.live ? wx.vis : 40000) * 1.7));
    v.time = (v.time + dt) % 600;
    v.dark = light.dark; v.frame = (v.frame + 1) % 1024;
    for (const k of ['sun', 'ambient', 'horizon', 'zenith']) Cesium.Cartesian3.clone(light[k], v[k]);
  }
}
