/* global Cesium */
// The surface of the globe: a sea with moving waves that mirrors the sky and glitters in the sun,
// and a little fine grain on the land close by, where the satellite picture runs out of detail.
const SOURCE = `
czm_material czm_getMaterial(czm_materialInput m) {
  czm_material o = czm_getDefaultMaterial(m);
  vec3 toEye = m.positionToEyeEC; float dist = length(toEye); vec3 v = toEye / dist;
  vec3 w = -(czm_inverseViewRotation * toEye);
  vec2 p = vec2(dot(w, eastWC), dot(w, northWC)) + offset.xy;
  float wet = smoothstep(0.30, 0.70, m.waterMask);
  if (wet > 0.01) {
    vec3 e = czm_viewRotation * eastWC, n = czm_viewRotation * northWC, up = normalize(czm_viewRotation * upWC);
    float t = offset.z;
    vec2 a = texture(waves, fract(p / 64.0 + t * vec2(0.011, 0.017))).xy - 0.5;
    vec2 b = texture(waves, fract(p / 256.0 + t * vec2(-0.006, 0.004))).xy - 0.5;
    vec2 c = texture(waves, fract(p / 1024.0 + t * vec2(0.0012, 0.0021))).xy - 0.5;
    float na = exp(-dist / 900.0), nb = exp(-dist / 4500.0);
    vec2 s = (a * 0.55 * na + b * 0.42 * nb + c * 0.30 * exp(-dist / 30000.0)) * rough;
    vec3 nrm = normalize(up - e * s.x - n * s.y);
    float nv = max(dot(nrm, v), 0.02), fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
    fres = min(fres, 0.72);
    vec3 r = reflect(-v, nrm);
    vec3 sky = mix(horizon, zenith, smoothstep(0.0, 0.55, max(dot(r, up), 0.0)));
    float tight = mix(90.0, 420.0, na);
    float glint = pow(max(dot(r, czm_lightDirectionEC), 0.0), tight) * mix(1.6, 3.2, na);
    // the sun's long path on the water, seen from far away
    vec3 flatR = reflect(-v, up);
    glint += pow(max(dot(flatR, czm_lightDirectionEC), 0.0), 42.0) * (0.25 + 2.2 * max(c.x + b.y * nb, 0.0)) * 0.55;
    vec3 deep = mix(vec3(0.012, 0.060, 0.085), vec3(0.03, 0.13, 0.15), clamp(0.5 + s.x * 2.0, 0.0, 1.0)) * (horizon.g * 1.25);
    o.diffuse = mix(deep, sky, fres) + sunColor * glint;
    o.alpha = wet * 0.80;
  } else {
    float near = 1.0 - smoothstep(120.0, 1400.0, dist);
    float g = texture(waves, fract(p / 16.0)).x + texture(waves, fract(p / 64.0)).y - 1.0;
    o.diffuse = vec3(g > 0.0 ? 1.0 : 0.0);
    float level = smoothstep(0.86, 0.98, dot(normalize(m.normalEC), normalize(czm_viewRotation * upWC)));  // it would smear on slopes
    o.alpha = clamp(abs(g) * 0.30, 0.0, 0.10) * near * level;
  }
  return o;
}`;

export class Ground {
  constructor(globe) {
    this.material = new Cesium.Material({
      translucent: false,
      fabric: {
        uniforms: {
          waves: Cesium.buildModuleUrl('Assets/Textures/waterNormals.jpg'),
          eastWC: new Cesium.Cartesian3(1, 0, 0), northWC: new Cesium.Cartesian3(0, 1, 0), upWC: new Cesium.Cartesian3(0, 0, 1),
          offset: new Cesium.Cartesian3(), horizon: new Cesium.Cartesian3(), zenith: new Cesium.Cartesian3(), sunColor: new Cesium.Cartesian3(), rough: 1,
        },
        source: SOURCE,
      },
    });
    globe.material = this.material;
    globe.showWaterEffect = false;
    this._off = { x: 0, y: 0, t: 0, lon: null, lat: null };
  }

  update(dt, sky, camCarto, light, windSpeed) {
    const u = this.material.uniforms, o = this._off, P = 1024;
    if (o.lon !== null) { o.x += (camCarto.longitude - o.lon) * Math.cos(camCarto.latitude) * 6378137; o.y += (camCarto.latitude - o.lat) * 6378137; }
    o.lon = camCarto.longitude; o.lat = camCarto.latitude;
    o.x = ((o.x % P) + P) % P; o.y = ((o.y % P) + P) % P; o.t = (o.t + dt) % 100000;
    u.offset = new Cesium.Cartesian3(o.x, o.y, o.t);
    u.eastWC = sky.east; u.northWC = sky.north; u.upWC = sky.up;
    u.horizon = light.horizon; u.zenith = light.zenith; u.sunColor = light.sun;
    u.rough = Math.min(1.7, 0.55 + windSpeed * 0.07);
  }
}
