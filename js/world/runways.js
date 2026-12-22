// Levels the ground under real runways. The open elevation data is ~30 m coarse and sometimes older than the
// airport (Istanbul's is from when it was still a mine), so runways would roll up and down hills.
const R = 6378137, D2R = Math.PI / 180;
const HALF_WIDTH = 130, OVERRUN = 320, BLEND = 700; // metres: level strip, level beyond the ends, fade into the land
let runways = null;

function loadRunways() {
  runways ||= fetch(new URL('../../data/airports.json', import.meta.url)).then(r => r.json())
    .then(j => j.airports.flatMap(a => a[8]).map(([, lat, lon, elev, , endLat, endLon, endElev]) => ({ lat, lon, elev, endLat, endLon, endElev }))
      .filter(r => [r.lat, r.lon, r.elev, r.endLat, r.endLon, r.endElev].every(Number.isFinite)))
    .catch(() => []);
  return runways;
}

const smooth = x => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** Metres outside the level strip (0 on it) and the runway height beside this point (metres from the first end). */
export function runwayProfile(len, dirE, dirN, e, n, elev, endElev) {
  const along = e * dirE + n * dirN, cross = Math.abs(e * dirN - n * dirE);
  const da = Math.max(0, -OVERRUN - along, along - len - OVERRUN), dc = Math.max(0, cross - HALF_WIDTH);
  return { out: Math.hypot(da, dc), h: elev + (endElev - elev) * Math.min(1, Math.max(0, along / len)) };
}

/** Returns new heights with the runways of this tile levelled (or the same array when there are none). */
export async function levelRunways(heights, size, west, north, east, south) {
  const latMid = (north + south) / 2, kx = D2R * R * Math.cos(latMid * D2R), ky = D2R * R, pad = 0.02;
  const near = (await loadRunways()).filter(r => Math.max(r.lat, r.endLat) > south - pad && Math.min(r.lat, r.endLat) < north + pad
    && Math.max(r.lon, r.endLon) > west - pad && Math.min(r.lon, r.endLon) < east + pad);
  if (!near.length) return heights;
  const strips = near.map(r => { const e = (r.endLon - r.lon) * kx, n = (r.endLat - r.lat) * ky, len = Math.hypot(e, n) || 1; return { ...r, len, dirE: e / len, dirN: n / len }; });
  const out = Float32Array.from(heights);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const lon = west + ((x + 0.5) / size) * (east - west), lat = north + ((y + 0.5) / size) * (south - north);
    let sum = 0, weight = 0, most = 0;
    for (const s of strips) {
      const p = runwayProfile(s.len, s.dirE, s.dirN, (lon - s.lon) * kx, (lat - s.lat) * ky, s.elev, s.endElev);
      if (p.out >= BLEND) continue;
      const w = 1 - smooth(p.out / BLEND), k = w ** 4 + 1e-6; // the nearest runway decides between close ones
      sum += p.h * k; weight += k; most = Math.max(most, w);
    }
    if (weight) { const i = y * size + x; out[i] = heights[i] + (sum / weight - heights[i]) * most; }
  }
  return out;
}
