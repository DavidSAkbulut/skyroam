/* global Cesium */
// Light inside the 3D cockpits. The sun only reaches what it can reach through the canopy or the windows, so
// patches of light slide over the panel as the aircraft turns; the footwell stays dark, metal and glass mirror
// the sky, and at night the legends and dials are lit from behind.
// Everything is worked out in the aircraft's own frame around the pilot's eye: x forward, y left, z up (metres).
const FRAGMENT = `
float pitHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float pitNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pitHash(i), pitHash(i + vec3(1,0,0)), f.x), mix(pitHash(i + vec3(0,1,0)), pitHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pitHash(i + vec3(0,0,1)), pitHash(i + vec3(1,0,1)), f.x), mix(pitHash(i + vec3(0,1,1)), pitHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float inside(float v, float lo, float hi, float soft) { return smoothstep(lo - soft, lo + soft, v) * (1.0 - smoothstep(hi - soft, hi + soft, v)); }
// 0..1: how much of a ray from p towards d leaves through glass. u_open: sill height, half width, front, roof (0 = glass canopy)
float throughGlass(vec3 p, vec3 d) {
  float sill = u_open.x, half_ = u_open.y, front = u_open.z, roof = u_open.w;
  if (roof <= 0.0) {
    float open = 1.0;
    if (p.z < sill) {
      if (d.z <= 0.01) return 0.0;
      float t = (sill - p.z) / d.z; vec3 q = p + d * t;
      float soft = 0.012 + t * 0.035;
      open = inside(q.y, -half_, half_, soft) * inside(q.x, -1.1, front, soft);
    }
    // the canopy bow throws a narrow shadow
    float tb = (u_bow - p.x) / (abs(d.x) < 1e-3 ? 1e-3 : d.x);
    if (u_bow > 0.0 && tb > 0.0) { vec3 q = p + d * tb; float r = length(vec2(q.y, q.z - sill)); open *= 1.0 - 0.9 * inside(r, half_ * 1.02, half_ * 1.02 + 0.055, 0.010 + tb * 0.02) * step(sill, q.z); }
    return open;
  }
  vec3 inv = 1.0 / (abs(d) + 1e-4);
  float tx = d.x > 0.0 ? max(front - p.x, 0.0) * inv.x : 1e3;
  float ty = max((d.y > 0.0 ? half_ + u_centre - p.y : half_ - u_centre + p.y), 0.0) * inv.y;
  float t = min(tx, ty); vec3 q = p + d * t;
  float soft = 0.015 + t * 0.03, win = inside(q.z, sill, roof, soft);
  if (tx < ty) win *= 1.0 - inside(q.y - u_centre, -0.045, 0.045, soft);        // centre post
  else win *= inside(q.x, -0.55, front - 0.16, soft);                           // side window
  return win;
}
void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  vec3 e = fsInput.attributes.positionEC, v = normalize(-e), n = normalize(material.normalEC);
  if (dot(n, v) < 0.0) n = -n;
  vec3 p = vec3(dot(e, u_fwd), dot(e, u_left), dot(e, u_up)) + u_head;
  mat3 toBody = transpose(mat3(u_fwd, u_left, u_up));
  vec3 N = toBody * n, V = toBody * v, L = toBody * normalize(czm_lightDirectionEC);
  bool outside = p.x > u_nose;                          // the nose ahead of the windscreen stands in the open
  float grain = outside ? 0.5 : pitNoise(p * 900.0), wear = pitNoise(p * 38.0);
  N = normalize(N + (vec3(grain, pitNoise(p * 900.0 + 7.3), pitNoise(p * 900.0 + 13.1)) - 0.5) * (outside ? 0.0 : 0.13 * u_grain));
  vec3 base = material.diffuse; float lum = dot(base, vec3(0.2126, 0.7152, 0.0722));
  // magnified lettering is a grey ramp from paint to panel: make the step steep again
  float onPanel = (outside ? 0.0 : 1.0) * smoothstep(0.22, 0.40, p.x) * smoothstep(0.12, -0.04, p.z - u_open.x);
  float step_ = lum + 0.55 * onPanel * (smoothstep(0.10, 0.42, lum) * 0.62 - lum) * smoothstep(0.03, 0.12, lum);
  base *= clamp(step_ / max(lum, 1e-3), 0.35, 1.9);
  vec3 albedo = (base + 0.010) * (1.0 + 0.14 * u_grain * (grain - 0.5)) * (0.90 + 0.20 * wear);
  vec3 f0 = max(material.specular, vec3(0.035)); float rough = clamp(material.roughness * 0.85 + 0.12 * (wear - 0.5), 0.24, 0.95);
  if (u_worn > 0.0 && !outside) {   // plain painted parts: scratches down to the metal, polished and greasy patches, dust in the grain
    float patch_ = smoothstep(0.42, 0.74, pitNoise(p * 9.0) * 0.6 + wear * 0.4);
    float streak = pitNoise(vec3(p.x * 40.0, p.y * 520.0, p.z * 90.0)) * pitNoise(vec3(p.x * 460.0, p.y * 34.0, p.z * 60.0));
    float scratch = smoothstep(0.52, 0.74, streak) * (0.25 + patch_);
    float chip = smoothstep(0.80, 0.90, pitNoise(p * 420.0)) * patch_ * patch_, dirt = pitNoise(p * 17.0 + 4.0) * (0.35 + 0.3 * wear);
    float metal = clamp(scratch * 0.30 + chip * 0.28, 0.0, 0.5) * u_worn * (1.0 - smoothstep(0.10, 0.22, lum));
    albedo = mix(albedo * (0.55 + 1.15 * dirt + 0.35 * patch_), vec3(0.12, 0.123, 0.127), metal);
    f0 = mix(f0, vec3(0.42), metal); rough = clamp(mix(rough, 0.36, max(metal, patch_ * 0.65)), 0.24, 0.95);
  }
  // how much sky this spot sees
  float depth = p.z - u_open.x, sky = mix(0.24, 1.0, smoothstep(-0.75, 0.05, depth));
  sky *= mix(0.30, 1.0, smoothstep(1.35, 0.60, p.x - max(depth, 0.0)));
  if (outside) sky = 1.0;
  float upw = 0.5 + 0.5 * N.z, back = 0.5 - 0.5 * N.x;
  vec3 amb = (u_ambient * mix(0.35, 1.0, upw) + u_horizon * 0.20 * back) * sky * material.occlusion;
  // sun
  float nl = max(dot(N, L), 0.0), vis = outside ? 1.0 : nl > 0.0 ? throughGlass(p + N * 0.004, L) : 0.0;
  vec3 sun = u_sun * vis;
  // light thrown back up from sunlit parts of the cockpit
  vec3 bounce = u_sun * max(L.z, 0.0) * vec3(0.11, 0.10, 0.085) * sky * (0.6 + 0.4 * max(-N.z, 0.0));
  vec3 H = normalize(L + V); float a = rough * rough, nh = max(dot(N, H), 0.0), nv = max(dot(N, V), 0.05);
  float den = nh * nh * (a * a - 1.0) + 1.0, D = a * a / (3.14159 * den * den);
  vec3 F = f0 + (1.0 - f0) * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  float k = a * 0.5 + 0.05, G = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  vec3 spec = min(F * D * G * 0.25, vec3(6.0)) * nl;
  vec3 R = reflect(-V, N);
  vec3 env = mix(u_ground, mix(u_horizon, u_zenith, smoothstep(0.0, 0.6, R.z)), smoothstep(-0.06, 0.06, R.z + depth * 0.4));
  vec3 Fv = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  env *= Fv * mix(0.9, 0.35, rough) * (outside ? 1.0 : mix(throughGlass(p, normalize(R + vec3(0.0, 0.0, 0.05))), 0.35, rough)) * sky;
  vec3 col = albedo * (amb * 1.55 + bounce + sun * nl * 1.35) + sun * spec + env;
  // night: dim flood light from under the glareshield, lettering and dials lit from behind
  float panel = onPanel;
  float letters = smoothstep(0.16, 0.45, lum) * panel;
  col += u_night * (albedo * u_flood * (0.35 + 0.65 * max(0.0, 0.6 * N.z - 0.6 * N.x)) * (0.25 + 0.75 * panel) + u_legend * letters * 0.60);
  col += material.emissive * mix(0.55, 0.9, u_night);
  if (u_clear > 0.5 && material.alpha < 0.95) {          // the windscreen of the model: clear glass, only a reflection
    float edge = pow(1.0 - nv, 4.0);
    col = env * 2.0 + sun * spec * 0.4 + u_horizon * 0.05; material.alpha = 0.03 + 0.22 * edge;
  }
  // everything is already lit: leave nothing for Cesium's own lighting
  material.diffuse = vec3(0.0); material.specular = vec3(0.0);
  #ifdef USE_CLEARCOAT
  material.clearcoatFactor = 0.0;
  #endif
  material.emissive = col;
}`;

// open: [sill height below the eye, half width, front edge ahead of the eye, roof above the eye (0: glass canopy)]
const KINDS = {
  bubble:    { open: [-0.30, 0.46, 1.25, 0], bow: 0.95, centre: 0, legend: [0.35, 1.0, 0.55], flood: [0.05, 0.075, 0.06] },
  kaan:      { open: [-0.25, 0.43, 1.30, 0], bow: 0.74, grain: 0.9, worn: 1, nose: 1.26, centre: 0, legend: [0.55, 0.95, 1.0], flood: [0.05, 0.065, 0.08] },
  hurjet:    { open: [-0.25, 0.42, 1.30, 0], bow: 1.02, grain: 0.9, worn: 1, nose: 1.26, centre: 0, legend: [0.45, 1.0, 0.60], flood: [0.05, 0.07, 0.06] },
  hurkus:    { open: [-0.24, 0.42, 1.35, 0], bow: 1.02, grain: 0.9, worn: 1, nose: 1.26, centre: 0, legend: [0.45, 1.0, 0.60], flood: [0.055, 0.075, 0.06] },
  warbird:   { open: [-0.22, 0.40, 1.00, 0], bow: 0.55, clear: true, centre: 0, legend: [0.75, 0.95, 0.50], flood: [0.10, 0.045, 0.03] },
  airliner:  { open: [-0.36, 1.15, 1.10, 0.55], bow: 0, centre: -0.55, legend: [1.0, 0.86, 0.62], flood: [0.09, 0.075, 0.055] },
  turboprop: { open: [-0.16, 0.80, 0.95, 0.38], bow: 0, centre: -0.38, legend: [1.0, 0.80, 0.52], flood: [0.09, 0.07, 0.05] },
  ga:        { open: [-0.20, 0.62, 0.95, 0.36], bow: 0, centre: -0.30, legend: [1.0, 0.84, 0.60], flood: [0.09, 0.06, 0.045] },
};

/** Panels are seen at a slant: ask the graphics card for its best texture filtering. */
export function sharpenTextures(model) {
  try {
    const most = Cesium.ContextLimits?.maximumTextureFilterAnisotropy || 16;
    for (const loader of model._loader?._gltfLoader?._textureLoaders || []) {
      const t = loader.texture;
      if (t && t.sampler.minificationFilter === Cesium.TextureMinificationFilter.LINEAR_MIPMAP_LINEAR) {
        t.sampler = new Cesium.Sampler({ wrapS: t.sampler.wrapS, wrapT: t.sampler.wrapT, minificationFilter: t.sampler.minificationFilter, magnificationFilter: t.sampler.magnificationFilter, maximumAnisotropy: Math.min(8, most) });
      }
    }
  } catch (e) { console.warn('Texture filtering left as it was', e); }
}

/** Which set of window measures fits a cockpit file. */
export function pitKind(url) { return Object.keys(KINDS).find(k => url.endsWith(`/${k}.glb`)) || 'bubble'; }

export class PitLight {
  constructor() {
    this.shaders = new Map();
    this.plain = false;
    this._r = new Cesium.Matrix3(); this._m = new Cesium.Matrix3(); this._v = new Cesium.Matrix3();
    this._a = [0, 1, 2].map(() => new Cesium.Cartesian3());
  }

  shaderFor(url) {
    const kind = pitKind(url);
    if (!this.shaders.has(kind)) this.shaders.set(kind, this._create(KINDS[kind]));
    return this.shaders.get(kind);
  }

  _create(k) {
    const T = Cesium.UniformType, vec = (v = [0, 0, 0]) => ({ type: T.VEC3, value: new Cesium.Cartesian3(...v) }), num = value => ({ type: T.FLOAT, value });
    const shader = new Cesium.CustomShader({
      uniforms: {
        u_fwd: vec([1, 0, 0]), u_left: vec([0, 1, 0]), u_up: vec([0, 0, 1]), u_head: vec(),
        u_open: { type: T.VEC4, value: new Cesium.Cartesian4(...k.open) }, u_bow: num(k.bow), u_centre: num(k.centre), u_night: num(0), u_clear: num(k.clear ? 1 : 0), u_grain: num(k.grain ?? 1), u_worn: num(k.worn ?? 0), u_nose: num(k.nose ?? 1e3),
        u_sun: vec(), u_ambient: vec(), u_horizon: vec(), u_zenith: vec(), u_ground: vec(), u_legend: vec(k.legend), u_flood: vec(k.flood),
      },
      fragmentShaderText: FRAGMENT,
    });
    shader.worn = k.worn ?? 0;
    return shader;
  }

  /** M: body → world; view: the camera's view matrix; head: the head's offset from the eye point (body frame). */
  update(shader, M, view, head, light) {
    const body = Cesium.Matrix4.getMatrix3(M, this._m), turn = Cesium.Matrix3.multiply(Cesium.Matrix4.getMatrix3(view, this._v), body, this._r);
    ['fwd', 'left', 'up'].forEach((name, i) => {
      const axis = Cesium.Matrix3.getColumn(turn, i, this._a[i]);
      shader.setUniform(`u_${name}`, Cesium.Cartesian3.normalize(axis, axis));
    });
    shader.setUniform('u_head', head);
    for (const k of ['sun', 'ambient', 'horizon', 'zenith']) shader.setUniform(`u_${k}`, light[k]);
    shader.setUniform('u_ground', light.bounce);
    shader.setUniform('u_night', light.dark);
    if (shader.worn) shader.setUniform('u_worn', this.plain ? 0 : shader.worn);   // weak graphics cards skip the wear
  }
}
