// Turns one elevation tile into a terrain mesh: a 65×65 grid with heights, normals and a water mask.
import { decodeElevation, sampleHeight, tileLat, tileLon } from './elevation.js';

const N = 65, MAX = 32767, D2R = Math.PI / 180, R = 6378137;
const sign = v => (v < 0 ? -1 : 1);

function octEncode(x, y, z, out, at) {
  const s = 1 / (Math.abs(x) + Math.abs(y) + Math.abs(z));
  let u = x * s, v = y * s;
  if (z < 0) { const a = (1 - Math.abs(v)) * sign(u); v = (1 - Math.abs(u)) * sign(v); u = a; }
  out[at] = Math.round((u * 0.5 + 0.5) * 255);
  out[at + 1] = Math.round((v * 0.5 + 0.5) * 255);
}

/** Blur the yes/no water mask a little, so the shader can draw a smooth coastline from it. */
function soften(mask) {
  const S = 256, r = 2, tmp = new Float32Array(S * S), out = new Uint8Array(S * S), at = v => Math.min(S - 1, Math.max(0, v));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let s = 0; for (let k = -r; k <= r; k++) s += mask[y * S + at(x + k)]; tmp[y * S + x] = s / (2 * r + 1); }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let s = 0; for (let k = -r; k <= r; k++) s += tmp[at(y + k) * S + x]; out[y * S + x] = s / (2 * r + 1); }
  return out;
}

async function build({ buffer, x, y, z }) {
  const { heights, water } = await decodeElevation(buffer, x, y, z);
  const grid = new Float32Array(N * N);
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const h = sampleHeight(heights, i / (N - 1), j / (N - 1));
    grid[j * N + i] = h; min = Math.min(min, h); max = Math.max(max, h);
  }
  const span = Math.max(1e-3, max - min);
  const north = tileLat(y, z), south = tileLat(y + 1, z), west = tileLon(x, z) * D2R, lonSpan = (2 * Math.PI) / 2 ** z;
  const q = new Uint16Array(N * N * 3), normals = new Uint8Array(N * N * 2);
  for (let j = 0; j < N; j++) {
    const lat = tileLat(y + j / (N - 1), z), la = lat * D2R, cosLat = Math.cos(la), sinLat = Math.sin(la);
    const cell = (lonSpan * R * cosLat) / (N - 1); // Mercator tiles are square on the ground
    for (let i = 0; i < N; i++) {
      const k = j * N + i;
      q[k] = Math.round((i / (N - 1)) * MAX);
      q[N * N + k] = Math.round(((lat - south) / (north - south)) * MAX);
      q[2 * N * N + k] = Math.round(((grid[k] - min) / span) * MAX);
      // normal from the full-resolution heights around the vertex
      const e = 0.5 / (N - 1), fx = i / (N - 1), fy = j / (N - 1);
      const de = (sampleHeight(heights, Math.min(1, fx + e), fy) - sampleHeight(heights, Math.max(0, fx - e), fy)) / (cell * (Math.min(1, fx + e) - Math.max(0, fx - e)) * (N - 1));
      const dn = (sampleHeight(heights, fx, Math.max(0, fy - e)) - sampleHeight(heights, fx, Math.min(1, fy + e))) / (cell * (Math.min(1, fy + e) - Math.max(0, fy - e)) * (N - 1));
      const lon = west + lonSpan * fx, len = Math.hypot(de, dn, 1), ne = -de / len, nn = -dn / len, nu = 1 / len;
      const sl = Math.sin(lon), cl = Math.cos(lon);
      octEncode(-sl * ne - sinLat * cl * nn + cosLat * cl * nu, cl * ne - sinLat * sl * nn + cosLat * sl * nu, cosLat * nn + sinLat * nu, normals, k * 2);
    }
  }
  let wet = 0;
  for (let i = 0; i < water.length; i++) if (water[i]) wet++;
  const mask = wet === 0 ? new Uint8Array([0]) : wet === water.length ? new Uint8Array([255]) : soften(water);
  return { q, normals, mask, min, max };
}

onmessage = async e => {
  const { id } = e.data;
  try {
    const r = await build(e.data);
    postMessage({ id, ...r }, [r.q.buffer, r.normals.buffer, r.mask.buffer]);
  } catch (err) { postMessage({ id, error: String(err) }); }
};
