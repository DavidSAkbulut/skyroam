// Graphics quality: four presets, a first guess from the graphics card, and a step down when it runs slowly.
export const QUALITY_MODES = ['auto', 'low', 'medium', 'high', 'ultra'];
const LEVELS = ['low', 'medium', 'high', 'ultra'];
export const PRESETS = {
  low:    { finish: true,  clouds: 0,  cloudScale: 0.3,  flare: false, sse: 3,    buildings: 2600, detail: 1500, msaa: 1, shadows: false, maxPixels: 1.0e6 },
  medium: { finish: true,  clouds: 34, cloudScale: 0.34, flare: true,  sse: 2.2,  buildings: 4500, detail: 2000, msaa: 2, shadows: false, maxPixels: 2.4e6 },
  high:   { finish: true,  clouds: 56, cloudScale: 0.5,  flare: true,  sse: 1.8,  buildings: 6500, detail: 2600, msaa: 4, shadows: false, maxPixels: 3.7e6 },
  ultra:  { finish: true,  clouds: 88, cloudScale: 0.6,  flare: true,  sse: 1.33, buildings: 8500, detail: 3600, msaa: 4, shadows: true,  maxPixels: 8.4e6 },
};

export function guessLevel(gl) {
  const touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
  const ext = gl?.getExtension?.('WEBGL_debug_renderer_info');
  const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter?.(gl.RENDERER) || '').toLowerCase();
  if (/swiftshader|llvmpipe|basic render|software/.test(name)) return 'low';
  if (touch) return /apple|adreno \(tm\) [78]\d\d|mali-g7[1-9]\d|immortalis|xclipse/.test(name) ? 'medium' : 'low';
  if (/nvidia|geforce|rtx|quadro|radeon rx|radeon pro|arc\(tm\) [ab]\d|apple m\d/.test(name)) return 'high';
  return 'medium';
}

export class Quality {
  constructor(mode, gl) {
    this.guess = guessLevel(gl);
    this.setMode(mode);
    this._time = 0; this._frames = 0; this._slow = 0;
  }

  setMode(mode) { this.mode = QUALITY_MODES.includes(mode) ? mode : 'auto'; this.level = this.mode === 'auto' ? this.guess : this.mode; }
  get preset() { return PRESETS[this.level]; }

  /** Call per frame while flying. In auto, two slow spells of 5 s in a row lower the level: returns true then. */
  measure(dt) {
    if (this.mode !== 'auto' || dt <= 0 || document.hidden) return false;
    this._time += dt; this._frames++;
    if (this._time < 5) return false;
    const fps = this._frames / this._time;
    this._time = this._frames = 0;
    this._slow = fps < 27 ? this._slow + 1 : 0;
    const i = LEVELS.indexOf(this.level);
    if (this._slow < 2 || i === 0) return false;
    this._slow = 0;
    this.level = this.guess = LEVELS[i - 1];
    return true;
  }
}
