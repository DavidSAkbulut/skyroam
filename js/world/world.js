/* global Cesium */
// Puts the realistic world together: light, sky, sea, cities and quality. main.js talks only to this.
import { Atmosphere } from './atmosphere.js';
import { Buildings } from './buildings.js';
import { createFacadeShader, lightFacade } from './facade.js';
import { Ground } from './ground.js';
import { lightFor } from './light.js';
import { Quality } from './quality.js';
import { Landmarks } from './landmarks.js';

export class World {
  constructor(viewer, weather, mode) {
    this.viewer = viewer; this.scene = viewer.scene; this.weather = weather;
    this.quality = new Quality(mode, this.scene.context._gl);
    this.atmosphere = new Atmosphere(this.scene);
    this.ground = new Ground(this.scene.globe);
    this.buildings = null;
    this.landmarks = null;
    this.light = null;
    this.onQuality = null;
    this._tick = 0;
    addEventListener('resize', () => this._resolution());
    this.scene.renderError.addEventListener(() => this._recover());
  }

  /** Cities and bridges, when the map in use has no buildings of its own. */
  addCities(imageryUrl) {
    this.buildings = new Buildings(this.scene, imageryUrl);
    this.landmarks = new Landmarks(this.scene, createFacadeShader([0.55, 0.12, 0.30]));
    this._applyBuildings();
  }

  /** A graphics card that can't run the effects: carry on once with the plain picture instead of stopping. */
  _recover() {
    if (this._recovered) return;
    this._recovered = true;
    setTimeout(async () => {
      await this.setQuality('low');
      this.viewer.container.querySelector('.cesium-widget-errorPanel')?.remove();
      this.viewer.useDefaultRenderLoop = true;
      this.onQuality?.('low');
    }, 0);
  }

  async setQuality(mode) { this.quality.setMode(mode); await this.apply(); }

  async apply() {
    const scene = this.scene, q = this._recovered ? { ...this.quality.preset, finish: false, clouds: 0 } : this.quality.preset;
    scene.globe.maximumScreenSpaceError = q.sse;
    scene.msaaSamples = q.msaa;
    scene.postProcessStages.fxaa.enabled = q.msaa < 4;   // it blurs fine detail; 4x multisampling already smooths the edges
    this._resolution();
    this._applyBuildings();
    this.viewer.shadows = q.shadows;
    this.viewer.terrainShadows = q.shadows ? Cesium.ShadowMode.RECEIVE_ONLY : Cesium.ShadowMode.DISABLED;
    Object.assign(this.viewer.shadowMap, { size: 2048, maximumDistance: 1800, softShadows: true, darkness: 0.45, fadingEnabled: true });
    try { await this.atmosphere.setQuality(q); }
    catch (e) { console.warn('Volumetric sky unavailable, using the simple one', e); this.atmosphere.volumetric = false; }
    this.weather.setVolumetric(this.atmosphere.volumetric);
  }

  _applyBuildings() {
    if (!this.buildings) return;
    this.buildings.radius = this.quality.preset.buildings; this.buildings.detailRadius = this.quality.preset.detail;
  }

  // Large high-density screens: cap the number of pixels, not the sharpness of small ones.
  _resolution() {
    const dpr = Math.min(devicePixelRatio || 1, 2), px = innerWidth * innerHeight * dpr * dpr;
    this.viewer.useBrowserRecommendedResolution = false;
    this.viewer.resolutionScale = Math.min(1, Math.sqrt(this.quality.preset.maxPixels / px)) * (dpr / (devicePixelRatio || 1));
  }

  /** The canopy in front of the camera: whether there is one, and how wet it is (0..1). */
  setGlass(on, wet) { this.atmosphere.v.glass = on ? 1 : 0; this.atmosphere.v.wet = on ? Math.min(1, wet) : 0; }

  /** Per frame, after the camera is placed. p: { lon, lat, h, hdg, v, g } in degrees and metres. */
  update(dt, p, sunElevation, dark, flying) {
    const wx = this.weather.now, wind = this.weather.windAt(900), cam = this.scene.camera.positionCartographic;
    if (!this.light || (this._tick++ % 10) === 0) this.light = lightFor(sunElevation, wx.live ? wx.cloud : 0, dark);
    this.atmosphere.update(dt, this.light, wx, { e: wind.e, n: wind.n }, p.g);
    this.weather.layer = { base: this.atmosphere.v.base, top: this.atmosphere.v.top };
    this.ground.update(dt, this.atmosphere.v, cam, this.light, wind.speed);
    if (this.buildings) {
      lightFacade(this.buildings.shader, this.light); lightFacade(this.landmarks.shader, this.light);
      this.buildings.update(p.lon, p.lat, p.h - (p.g || 0), p.v, p.hdg);
      this.landmarks.update(p.lon, p.lat);
    }
    if (flying && this.quality.measure(dt)) this.apply().then(() => this.onQuality?.(this.quality.level));
  }
}
