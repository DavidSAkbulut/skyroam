/* global Cesium */
// One shader for everything man-made: walls with windows (lit at night), curtain-wall glass that mirrors the
// sky, stone, lead domes, steel, and roofs with the satellite picture. Lit by the real sun.
const FRAGMENT = `
float fcHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  vec2 uv = fsInput.attributes.texCoord_0;
  float seed = fsInput.attributes.texCoord_1.x, kind = fsInput.attributes.texCoord_1.y;
  vec3 n = normalize(fsInput.attributes.normalEC), v = normalize(-fsInput.attributes.positionEC);
  vec3 up = normalize(czm_viewRotation * normalize(fsInput.attributes.positionWC));
  vec3 albedo = material.diffuse, glow = vec3(0.0);
  float gloss = 0.0, ao = 1.0;
  bool wall = kind < 0.5 || (kind > 1.5 && kind < 2.5);
  if (wall) {
    bool glassy = kind > 1.5;
    float s2 = fract(seed * 17.31), s3 = fract(seed * 53.7);
    vec3 paint = s2 < 0.3 ? vec3(0.80, 0.74, 0.64) : s2 < 0.55 ? vec3(0.82, 0.80, 0.76) : s2 < 0.7 ? vec3(0.72, 0.55, 0.42) : s2 < 0.85 ? vec3(0.62, 0.61, 0.59) : vec3(0.78, 0.68, 0.50);
    paint *= 0.62 + 0.25 * s3;
    vec2 cell = glassy ? vec2(1.8, 3.6) : vec2(2.6 + s3 * 1.2, 3.1);
    vec2 g = uv / cell, id = floor(g), f = fract(g), w = max(fwidth(g), vec2(1e-4));
    vec2 lo = glassy ? vec2(0.05, 0.14) : vec2(0.27, 0.30), hi = glassy ? vec2(0.95, 0.97) : vec2(0.73, 0.80);
    vec2 a = smoothstep(lo - w, lo + w, f) * (1.0 - smoothstep(hi - w, hi + w, f));
    float far = smoothstep(0.35, 1.1, max(w.x, w.y));
    float win = mix(a.x * a.y, (hi.x - lo.x) * (hi.y - lo.y), far) * step(0.6, uv.y);
    float r = fcHash(id + floor(seed * 971.0));
    vec3 pane = glassy ? mix(vec3(0.10, 0.16, 0.20), vec3(0.16, 0.20, 0.22), s3) : vec3(0.07, 0.09, 0.11) + 0.10 * r;
    albedo = mix(paint, pane, win);
    albedo *= mix(1.0, 0.86, (1.0 - smoothstep(0.0, 0.08 + w.y, f.y)) * (1.0 - far)); // floor lines
    gloss = win * (glassy ? 0.85 : 0.45);
    // far away single windows blur together: light whole groups of them instead, so a city still sparkles
    float group = fcHash(floor(id / vec2(5.0, 3.0)) + floor(seed * 613.0));
    float busy = glassy ? mix(0.03, 0.34, s2 * s2) : mix(0.10, 0.34, s2);                       // how many are awake in this building
    float office = glassy ? step(0.90, fcHash(vec2(id.y, floor(seed * 389.0)))) * 0.55 : 0.0;   // a floor still working late
    float share = clamp(busy + office, 0.0, 1.0);
    float lit = mix(step(1.0 - share, r), share * (0.35 + 3.2 * pow(group, 4.0)), far);
    vec3 lamp = mix(vec3(1.0, 0.62, 0.28), vec3(0.85, 0.92, 1.0), glassy ? 0.55 * r : step(0.93, r));
    glow = lamp * win * lit * (0.38 + 0.75 * fract(r * 77.7)) * u_dark;
    glow += vec3(1.0, 0.55, 0.22) * 0.42 * exp(-max(uv.y, 0.0) / 3.5) * u_dark;                 // street light on the lowest floors
    ao = mix(0.55, 1.0, smoothstep(-1.0, 11.0, uv.y));
  } else if (kind < 1.5) {
    albedo = pow(albedo, vec3(0.92)) * 1.04;
    glow = albedo * vec3(0.55, 0.50, 0.62) * 0.16 * u_dark;
  } else if (kind < 3.5) {
    albedo = vec3(0.66, 0.61, 0.53) * (0.9 + 0.1 * fcHash(floor(uv / vec2(1.4, 0.7))));
    glow = vec3(1.0, 0.70, 0.36) * mix(0.75, 0.30, clamp(uv.y / 45.0, 0.0, 1.0)) * u_dark;                                                 // floodlit monuments
  } else if (kind < 4.5) {
    albedo = vec3(0.30, 0.34, 0.37); gloss = 0.35; glow = vec3(0.9, 0.7, 0.45) * 0.08 * u_dark;
  } else {
    albedo = vec3(0.50, 0.52, 0.54); gloss = 0.15; glow = u_accent * u_dark;
  }
  float sun = max(dot(n, czm_lightDirectionEC), 0.0);
  float sky = 0.5 + 0.5 * dot(n, up);
  vec3 r = reflect(-v, n);
  float rUp = dot(r, up), fres = 0.06 + 0.94 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 env = mix(u_horizon, u_zenith, smoothstep(0.0, 0.7, rUp)) * smoothstep(-0.25, 0.05, rUp);
  float spec = pow(max(dot(r, czm_lightDirectionEC), 0.0), 220.0) * 5.0;
  vec3 lightIn = u_sun * sun + mix(u_bounce, u_ambient, sky) * ao;
  material.diffuse = albedo * lightIn + (env * mix(fres, 0.42, gloss * 0.6) + u_sun * spec) * gloss + glow;
  material.alpha = 1.0;
}`;

const V3 = () => new Cesium.Cartesian3();

/** The shared light values; sky-light.js fills them in every frame. */
export function createFacadeShader(accent = [0.3, 0.3, 0.32]) {
  const T = Cesium.UniformType;
  return new Cesium.CustomShader({
    lightingModel: Cesium.LightingModel.UNLIT,
    uniforms: {
      u_dark: { type: T.FLOAT, value: 0 },
      u_sun: { type: T.VEC3, value: V3() }, u_ambient: { type: T.VEC3, value: V3() }, u_bounce: { type: T.VEC3, value: V3() },
      u_horizon: { type: T.VEC3, value: V3() }, u_zenith: { type: T.VEC3, value: V3() },
      u_accent: { type: T.VEC3, value: new Cesium.Cartesian3(...accent) },
    },
    fragmentShaderText: FRAGMENT,
  });
}

export function lightFacade(shader, light) {
  shader.setUniform('u_dark', light.dark);
  for (const k of ['sun', 'ambient', 'bounce', 'horizon', 'zenith']) shader.setUniform(`u_${k}`, light[k]);
}
