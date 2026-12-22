// Tileable 3D cloud noise (Perlin-Worley shape, Worley detail), packed as slices in one 2D picture:
// 8×8 slices of 64×64, each with a 1-pixel border so it can be filtered across the wrap.
const S = 64, PAD = S + 2, COLS = 8;
const mod = (a, n) => ((a % n) + n) % n;
function rnd(x, y, z, k) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function worley(freq, seed) {
  const pts = new Float32Array(freq ** 3 * 3), out = new Float32Array(S ** 3), cell = S / freq;
  for (let i = 0, z = 0; z < freq; z++) for (let y = 0; y < freq; y++) for (let x = 0; x < freq; x++) for (let k = 0; k < 3; k++) pts[i++] = rnd(x, y, z, seed + k);
  for (let i = 0, z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = x / cell, py = y / cell, pz = z / cell, cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
    let best = 9;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const k = (mod(cz + c, freq) * freq * freq + mod(cy + b, freq) * freq + mod(cx + a, freq)) * 3;
      const dx = cx + a + pts[k] - px, dy = cy + b + pts[k + 1] - py, dz = cz + c + pts[k + 2] - pz, d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    out[i++] = 1 - Math.min(1, Math.sqrt(best));
  }
  return out;
}

function value(freq, seed) {
  const out = new Float32Array(S ** 3), cell = S / freq, f = t => t * t * t * (t * (t * 6 - 15) + 10), mix = (a, b, t) => a + (b - a) * t;
  const at = (x, y, z) => rnd(mod(x, freq), mod(y, freq), mod(z, freq), seed);
  for (let i = 0, z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = x / cell, py = y / cell, pz = z / cell, a = Math.floor(px), b = Math.floor(py), c = Math.floor(pz), u = f(px - a), v = f(py - b), w = f(pz - c);
    out[i++] = mix(mix(mix(at(a, b, c), at(a + 1, b, c), u), mix(at(a, b + 1, c), at(a + 1, b + 1, c), u), v), mix(mix(at(a, b, c + 1), at(a + 1, b, c + 1), u), mix(at(a, b + 1, c + 1), at(a + 1, b + 1, c + 1), u), v), w);
  }
  return out;
}

onmessage = e => {
  try {
    const w4 = worley(4, 1), w8 = worley(8, 5), w16 = worley(16, 9), v4 = value(4, 20), v8 = value(8, 21), v16 = value(16, 22);
    const n = S ** 3, shape = new Float32Array(n), detail = new Float32Array(n);
    let lo = 9, hi = -9;
    for (let i = 0; i < n; i++) {
      const perlin = v4[i] * 0.55 + v8[i] * 0.3 + v16[i] * 0.15, cells = w4[i] * 0.625 + w8[i] * 0.25 + w16[i] * 0.125;
      shape[i] = perlin * 0.45 + cells * 0.55; detail[i] = w8[i] * 0.6 + w16[i] * 0.4;
      lo = Math.min(lo, shape[i]); hi = Math.max(hi, shape[i]);
    }
    const W = PAD * COLS, out = new Uint8Array(W * W * 4);
    for (let z = 0; z < S; z++) for (let y = -1; y <= S; y++) for (let x = -1; x <= S; x++) {
      const k = z * S * S + mod(y, S) * S + mod(x, S), o = (((z >> 3) * PAD + y + 1) * W + (z & 7) * PAD + x + 1) * 4, up = mod(z + 1, S) * S * S + mod(y, S) * S + mod(x, S);
      // the next slice up rides along in b and a, so one lookup gives both sides of the interpolation
      out[o] = ((shape[k] - lo) / (hi - lo)) * 255; out[o + 1] = detail[k] * 255;
      out[o + 2] = ((shape[up] - lo) / (hi - lo)) * 255; out[o + 3] = detail[up] * 255;
    }
    postMessage({ id: e.data.id, pixels: out, size: W }, [out.buffer]);
  } catch (err) { postMessage({ id: e.data.id, error: String(err) }); }
};
