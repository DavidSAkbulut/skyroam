// Shader sources for the sky pass: ray-marched clouds at reduced size, then one full-size pass that adds
// them together with cloud shadows, haze, sun glare and the colour grade.
const COMMON = `
uniform sampler2D u_noise;
uniform vec3 u_east, u_north, u_up, u_sunLocal, u_drift;
uniform vec3 u_sun, u_ambient, u_horizon, u_zenith;
uniform float u_height, u_base, u_top, u_cover, u_thick;
const float EARTH = 6371000.0;
vec2 noise3(vec3 p) {                       // p in noise periods
  p = fract(p) * 64.0;
  float z = floor(p.z), f = p.z - z;
  vec2 slice = vec2(mod(z, 8.0), floor(z / 8.0));
  vec4 t = textureLod(u_noise, (slice * 66.0 + 1.0 + p.xy) / 528.0, 0.0);
  return mix(t.rg, t.ba, f);
}
float remap(float v, float a, float b) { return clamp((v - a) / (b - a), 0.0, 1.0); }
float density(vec3 p, bool fine) {          // p: metres east, north, above the ellipsoid
  float h = (p.z - u_base) / (u_top - u_base);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec3 q = vec3(p.xy + u_drift.xy, p.z);
  float field = noise3(vec3(q.xy / 23040.0, 0.31)).r;
  float cover = clamp(u_cover + (field - 0.5) * 1.1 * (1.0 - u_cover * u_cover), 0.0, 1.0);
  float shape = noise3(vec3(q.xy, q.z * 1.25) / 3840.0).r;
  float round_ = smoothstep(0.0, 0.10, h) * (1.0 - smoothstep(mix(0.25, 0.75, cover), 1.0, h));
  float d = remap(shape * mix(0.72, 1.0, round_) , 1.0 - cover * 0.92, 1.0) * round_;
  if (fine && d > 0.0) d = remap(d, (1.0 - noise3(vec3(q.xy + vec2(u_drift.z), q.z) / 640.0).g) * 0.34 * (1.0 - d * 0.6), 1.0);
  return d;
}
vec3 localRay(vec2 uv) {
  vec4 e = czm_inverseProjection * vec4(uv * 2.0 - 1.0, -1.0, 1.0);   // the near plane: the far one loses all precision in the cockpit
  vec3 w = mat3(czm_inverseView) * normalize(e.xyz / e.w);
  return vec3(dot(w, u_east), dot(w, u_north), dot(w, u_up));
}
float sceneDistance(sampler2D depths, vec2 uv) {
  float z = texture(depths, uv).r;
  if (z >= 1.0) return 1.0e9;
  vec4 e = czm_windowToEyeCoordinates(uv * czm_viewport.zw + czm_viewport.xy, z);
  return length(e.xyz / e.w);
}
vec3 pointAt(vec3 d, float t) { return vec3(d.xy * t, u_height + d.z * t + dot(d.xy, d.xy) * t * t / (2.0 * EARTH)); }
`;

export const CLOUDS_FS = `${COMMON}
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform float u_steps, u_frame;
in vec2 v_textureCoordinates;
vec2 crossings(float b, float a, float level) {  // the two distances where the ray is at this height
  float c = u_height - level, q = b * b - 4.0 * a * c;
  if (q < 0.0) return vec2(-1.0);
  float s = -0.5 * (b + (b < 0.0 ? -1.0 : 1.0) * sqrt(q));
  float t1 = s / a, t2 = abs(s) < 1e-9 ? -1.0 : c / s;
  return vec2(min(t1, t2), max(t1, t2));
}
float firstAhead(vec2 t) { return t.x > 0.0 ? t.x : t.y; }
float phase(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
void main() {
  out_FragColor = vec4(0.0);
  if (u_cover < 0.02) return;
  vec3 d = localRay(v_textureCoordinates);
  float a = max(dot(d.xy, d.xy) / (2.0 * EARTH), 1e-11);
  float tb = firstAhead(crossings(d.z, a, u_base)), tt = firstAhead(crossings(d.z, a, u_top)), t0, t1;
  if (u_height < u_base) { t0 = tb; t1 = tt; }
  else if (u_height > u_top) {
    vec2 k = crossings(d.z, a, u_top);
    if (k.x <= 0.0) return;
    t0 = k.x; t1 = tb > 0.0 ? tb : k.y;
  } else { t0 = 0.0; t1 = tb > 0.0 && tt > 0.0 ? min(tb, tt) : max(tb, tt); }
  if (t0 < 0.0 || t1 <= t0) return;
  t1 = min(min(t1, 60000.0), sceneDistance(depthTexture, v_textureCoordinates));
  if (t1 <= t0) return;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float mu = dot(d, u_sunLocal);
  float ph = mix(phase(mu, 0.72) * 0.55, phase(mu, -0.18), 0.55);
  vec3 L = normalize(vec3(u_sunLocal.xy, max(u_sunLocal.z, 0.06)));
  float t = t0, trans = 1.0, seen = 0.0, weight = 0.0; vec3 light = vec3(0.0);
  float dt = max(45.0, t0 * 0.022);
  t += dt * jitter;
  for (int i = 0; i < 96; i++) {
    if (float(i) >= u_steps || t > t1 || trans < 0.02) break;
    vec3 p = pointAt(d, t);
    float den = density(p, t < 22000.0);
    if (den > 0.004) {
      float sum = 0.0, ls = (u_top - u_base) * 0.055;
      for (int j = 0; j < 4; j++) { p += L * ls; sum += density(p, false) * ls; ls *= 1.9; }
      float od = sum * u_thick, h = clamp((pointAt(d, t).z - u_base) / (u_top - u_base), 0.0, 1.0);
      float beer = max(exp(-od), exp(-od * 0.22) * 0.42);
      float powder = 1.0 - exp(-den * u_thick * 160.0);
      vec3 s = u_sun * beer * ph * mix(0.6, 1.0, powder) * 1.15 + mix(u_ambient * 0.75, u_ambient * 1.25 + u_zenith * 0.22, h);
      float stepT = exp(-den * u_thick * dt);
      float part = trans * (1.0 - stepT);
      light += s * part; seen += t * part; weight += part;
      trans *= stepT;
      dt = max(45.0, t * 0.022);
    } else dt = max(75.0, t * 0.040);
    t += dt;
  }
  float alpha = 1.0 - trans;
  if (alpha < 0.003) return;
  float dist = seen / max(weight, 1e-4);
  float air = 1.0 - exp(-dist / 38000.0);            // far clouds sink into the haze
  light = mix(light, u_horizon * alpha, air);
  alpha *= 1.0 - smoothstep(38000.0, 58000.0, dist);
  light *= 1.0 - smoothstep(38000.0, 58000.0, dist);
  out_FragColor = vec4(light, alpha);
}`;

export const FINISH_FS = `${COMMON}
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform sampler2D u_clouds;
uniform float u_hazeLength, u_dark, u_hasClouds, u_flare, u_glass, u_wet, u_time;
in vec2 v_textureCoordinates;
vec4 cloudsAt(vec2 uv) {
  if (u_hasClouds < 0.5) return vec4(0.0);
  vec2 px = 1.0 / vec2(textureSize(u_clouds, 0));
  vec4 c = vec4(0.0);                                // any 3x3 block of the jitter pattern averages out evenly
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(u_clouds, uv + px * vec2(float(x), float(y)));
  return c / 9.0;
}
float hash2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// drops on the canopy: they bead, then the airstream drives them up and outwards; xy bends the view, z is the drop
vec3 dropsOn(vec2 uv, float scale, float speed) {
  vec2 q = (uv - vec2(0.5, 0.15)) * vec2(czm_viewport.z / czm_viewport.w, 1.0);
  vec2 st = vec2(atan(q.x, q.y) * 1.6, log(length(q) + 0.05) * 1.2) * scale; st.y -= u_time * speed;
  vec2 id = floor(st), f = fract(st) - 0.5; float h = hash2(id), h2 = fract(h * 57.3);
  if (h > u_wet * 0.75) return vec3(0.0);
  vec2 o = f - (vec2(h2, fract(h * 91.7)) - 0.5) * 0.5; o.y *= 0.55;
  float r = 0.09 + 0.15 * h2, m = smoothstep(r, r * 0.55, length(o));
  vec2 out_ = normalize(q + 1e-4), side = vec2(out_.y, -out_.x);
  return vec3((side * o.x + out_ * o.y) / r * m, m);
}
// thin scratches in the perspex: only those that run around the sun catch its light
float scratches(vec2 r) {
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    float k = 9.0 + 7.0 * float(i); vec2 g = r * k + float(i) * 3.7, id = floor(g), f = fract(g) - 0.5; float h = hash2(id + float(i) * 17.0), a = h * 6.2832;
    vec2 d = vec2(cos(a), sin(a)); float off = dot(f, vec2(-d.y, d.x)) - (fract(h * 31.0) - 0.5) * 0.4;
    float w = fwidth(off);
    s += smoothstep(1.3 * w, 0.0, abs(off)) * smoothstep(0.5, 0.1, abs(dot(f, d))) * pow(1.0 - abs(dot(d, normalize(r + 1e-4))), 6.0);
  }
  return s;
}
void main() {
  vec2 uv = v_textureCoordinates;
  bool pane = u_glass > 0.5 && sceneDistance(depthTexture, uv) > 6.0;   // seen through the canopy
  vec3 drop = vec3(0.0);
  if (pane && u_wet > 0.01) {
    drop = dropsOn(uv, 13.0, 0.9) + dropsOn(uv + 0.37, 24.0, 0.45);
    vec2 bent = clamp(uv - drop.xy * 0.045, 0.001, 0.999);
    if (sceneDistance(depthTexture, bent) > 6.0) uv = bent;
  }
  vec3 col = texture(colorTexture, uv).rgb;
  // sharpen: a touch on the world, two widths of it on the instrument panel, whose textures are magnified
  float near = u_glass > 0.5 && !pane ? 1.0 : 0.0;
  vec2 one = 1.0 / czm_viewport.zw;
  vec3 a1 = texture(colorTexture, uv + vec2(one.x, 0.0)).rgb, a2 = texture(colorTexture, uv - vec2(one.x, 0.0)).rgb, a3 = texture(colorTexture, uv + vec2(0.0, one.y)).rgb, a4 = texture(colorTexture, uv - vec2(0.0, one.y)).rgb;
  vec3 lowest = min(col, min(min(a1, a2), min(a3, a4))), highest = max(col, max(max(a1, a2), max(a3, a4)));
  vec3 crisp = col + (col - (a1 + a2 + a3 + a4) * 0.25) * mix(0.35, 0.8, near);
  if (near > 0.5) {
    vec2 wide = one * 2.6 * czm_viewport.w / 1080.0; vec3 b = vec3(0.0);
    for (int i = 0; i < 8; i++) { float t = float(i) * 0.7854; vec2 q = uv + vec2(cos(t), sin(t)) * wide; vec3 c = texture(colorTexture, q).rgb; b += c; lowest = min(lowest, c); highest = max(highest, c); }
    crisp += (col - b / 8.0) * 1.1;
  }
  vec3 room = (highest - lowest) * 0.12;                // no bright or dark rims
  col = clamp(crisp, max(lowest - room, 0.0), highest + room);
  vec3 d = localRay(uv);
  float dist = sceneDistance(depthTexture, uv), low = 1.0 - u_dark;
  bool isSky = dist > 9.0e8;
  if (!isSky) {
    vec3 p = pointAt(d, dist);
    if (u_hasClouds > 0.5 && u_cover > 0.02 && u_cover < 0.97 && u_sunLocal.z > 0.05 && p.z < u_base && dist > 60.0) {
      vec3 L = u_sunLocal;                            // the shadow of the clouds on the land
      float s = density(p + L * ((mix(u_base, u_top, 0.22) - p.z) / L.z), false) + density(p + L * ((mix(u_base, u_top, 0.45) - p.z) / L.z), false);
      col *= 1.0 - 0.38 * smoothstep(0.02, 0.45, s) * smoothstep(0.05, 0.25, L.z) * (1.0 - smoothstep(30000.0, 60000.0, dist));
    }
    float thin = exp(-max(0.0, (u_height + p.z) * 0.5) / 2600.0);
    float haze = 1.0 - exp(-max(0.0, dist - 300.0) * thin / u_hazeLength);
    float toward = pow(max(dot(d, u_sunLocal), 0.0), 6.0);
    col = mix(col, u_horizon * 0.94 + u_sun * toward * 0.22, haze * 0.92);
  }
  if (isSky) {                                         // with a low sun the air still glows on the far side of the sky
    float glow = low * (1.0 - smoothstep(0.10, 0.35, u_sunLocal.z)), side = 0.5 + 0.5 * dot(normalize(d.xy + 1e-5), normalize(u_sunLocal.xy + 1e-5));
    vec3 edge = u_horizon * mix(vec3(0.60, 0.62, 0.92), vec3(1.0), side * side);
    vec3 air = mix(edge, u_zenith, smoothstep(0.0, 0.50, d.z));
    col = mix(col, mix(air, max(col, air), side * side), 0.92 * glow);
  }
  vec4 cl = cloudsAt(uv);
  col = col * (1.0 - cl.a) + cl.rgb;
  if (u_dark > 0.3) {                                  // city lights bleed a little into the night air
    vec2 px = 1.0 / czm_viewport.zw; vec3 halo = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 2.399963, r = 1.6 * sqrt(float(i) + 0.5) * czm_viewport.w / 900.0;
      halo += max(texture(colorTexture, uv + vec2(cos(a), sin(a)) * r * 2.2 * px).rgb - 0.30, 0.0);
    }
    col += halo * 0.11 * u_dark;
  }
  // glare around the sun, hidden by land, aircraft and cloud
  vec4 sc = czm_projection * vec4(czm_viewRotation * (u_east * u_sunLocal.x + u_north * u_sunLocal.y + u_up * u_sunLocal.z), 0.0);
  if (sc.w > 0.0 && u_sunLocal.z > -0.03) {
    vec2 s = sc.xy / sc.w * 0.5 + 0.5, asp = vec2(czm_viewport.z / czm_viewport.w, 1.0), r = (uv - s) * asp;
    float edge = smoothstep(-0.25, 0.05, s.x) * smoothstep(1.25, 0.95, s.x) * smoothstep(-0.25, 0.05, s.y) * smoothstep(1.25, 0.95, s.y), open = 0.0;
    for (int i = 0; i < 5; i++) {
      vec2 q = clamp(s + vec2(i == 1 ? 0.008 : i == 2 ? -0.008 : 0.0, i == 3 ? 0.012 : i == 4 ? -0.012 : 0.0), 0.001, 0.999);
      open += texture(depthTexture, q).r >= 1.0 ? 1.0 - texture(u_clouds, q).a * u_hasClouds : 0.0;
    }
    open *= 0.2 * edge * (1.0 - u_cover * u_cover);
    float l = length(r);
    vec3 warm = u_sun / max(max(u_sun.r, u_sun.g), 0.2);
    col += warm * open * (0.55 * exp(-l * 9.0) + 0.20 * exp(-l * 2.6) + 0.9 * exp(-l * 60.0));
    if (u_flare > 0.5) {                              // faint lens ghosts through the middle of the frame
      vec2 axis = 0.5 - s;
      for (int i = 1; i < 5; i++) {
        float k = float(i), size = 0.018 + 0.014 * mod(k * 1.7, 3.0), g = length((uv - (s + axis * (0.55 * k))) * asp);
        col += open * 0.035 * smoothstep(size, size * 0.75, g) * (i == 2 ? vec3(0.5, 0.9, 0.7) : i == 3 ? vec3(0.9, 0.6, 0.4) : vec3(0.5, 0.65, 1.0));
      }
    }
  }
  if (pane) {                                            // the canopy itself
    vec2 g = v_textureCoordinates, asp = vec2(czm_viewport.z / czm_viewport.w, 1.0);
    col *= vec3(0.955, 0.970, 0.950);
    float smear = noise3(vec3(g * asp * 0.9, 0.2)).r * 0.6 + noise3(vec3(g.x * 5.0, g.y * 0.8, 0.7)).g * 0.4;
    float toward = pow(max(dot(d, u_sunLocal), 0.0), 3.0) * step(0.0, u_sunLocal.z);
    col += u_sun * toward * smear * 0.10 * (1.0 - u_cover * u_cover) + u_horizon * low * 0.030 * smoothstep(0.55, 1.0, g.y) * smear;
    if (sc.w > 0.0 && u_sunLocal.z > 0.0) { vec2 r = (g - (sc.xy / sc.w * 0.5 + 0.5)) * asp; col += u_sun * scratches(r) * exp(-length(r) * 3.2) * 0.30 * (1.0 - u_cover * u_cover); }
    col += drop.z * (u_horizon * 0.10 * smoothstep(0.0, 0.9, drop.y) - 0.05 * smoothstep(0.0, 0.9, -drop.y)) * (0.25 + 0.75 * low);
  }
  col *= 1.0 + 0.16 * low;
  col = pow(max(col, 0.0), vec3(1.0 - 0.10 * low));  // open the shadows by day
  // grade: soft shoulder, gentle contrast, a little colour, vignette, and noise against banding
  col = max(col, 0.0);
  col = col / (1.0 + max(col - 0.82, 0.0) * 0.85);
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.28 * low + 0.08);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lum), col, 1.10);
  col += vec3(0.010, 0.002, -0.008) * smoothstep(0.35, 0.9, lum) * low + vec3(-0.004, 0.0, 0.008) * (1.0 - smoothstep(0.0, 0.4, lum)) * low;
  vec2 q = uv - 0.5;
  col *= 1.0 - dot(q, q) * 0.38;
  col += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  out_FragColor = vec4(col, 1.0);
}`;
