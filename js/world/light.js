/* global Cesium */
// The colours of the light for the sun's height: used by the clouds, the sea, the buildings and the haze,
// so everything in the picture agrees. Values are linear-ish 0..1 for display.
const KEYS = [ // sun elevation, sunlight, sky at the horizon, sky overhead, ambient
  [-12, [0.03, 0.04, 0.075], [0.055, 0.065, 0.105], [0.012, 0.02, 0.05], [0.050, 0.060, 0.100]],
  [-5, [0.10, 0.07, 0.09], [0.30, 0.22, 0.26], [0.05, 0.07, 0.15], [0.09, 0.09, 0.14]],
  [0, [0.85, 0.36, 0.14], [0.86, 0.52, 0.34], [0.17, 0.24, 0.42], [0.22, 0.21, 0.27]],
  [6, [1.10, 0.66, 0.36], [0.86, 0.70, 0.55], [0.22, 0.36, 0.60], [0.30, 0.32, 0.39]],
  [18, [1.18, 0.98, 0.76], [0.74, 0.80, 0.86], [0.20, 0.40, 0.70], [0.34, 0.40, 0.50]],
  [45, [1.20, 1.12, 1.00], [0.68, 0.80, 0.92], [0.17, 0.38, 0.72], [0.36, 0.43, 0.54]],
];
const mix = (a, b, t) => a + (b - a) * t;

/** → { sun, horizon, zenith, ambient, bounce: Cartesian3, dark } */
export function lightFor(elev, overcast, dark) {
  let i = 0;
  while (i < KEYS.length - 2 && elev > KEYS[i + 1][0]) i++;
  const [a, b] = [KEYS[i], KEYS[i + 1]], t = Math.min(1, Math.max(0, (elev - a[0]) / (b[0] - a[0])));
  const col = k => a[k].map((v, n) => mix(v, b[k][n], t));
  const grey = (c, amount, gain) => { const l = (c[0] + c[1] + c[2]) / 3; return c.map(v => mix(v, l, amount) * gain); };
  const o = overcast * overcast, v3 = c => new Cesium.Cartesian3(...c);
  const ambient = grey(col(4), o * 0.7, 1 + o * 0.15);
  return {
    dark,
    sun: v3(col(1).map(v => v * (1 - 0.88 * o))),
    horizon: v3(grey(col(2), o * 0.8, 1 - 0.25 * o)),
    zenith: v3(grey(col(3), o * 0.8, 1 + 0.35 * o)),
    ambient: v3(ambient),
    bounce: v3(ambient.map((v, n) => v * [0.52, 0.48, 0.42][n])),
  };
}
