// Shared by the terrain and building workers: open elevation tiles (Terrain Tiles on AWS, "terrarium"
// encoding, no key) decoded to metres. Sea is flattened to 0; land below sea level is kept.

import { readPng } from './png.js';
import { levelRunways } from './runways.js';

export const ELEVATION_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const TILE_PX = 256;

// Dry land below sea level: [west, south, east, north, height below which it is water after all]
// The boxes stay clear of the open coast, where the sea has to stay at 0.
const BELOW_SEA = [
  [35.3, 30.2, 36.0, 33.1, -431],   // Dead Sea, Jordan valley
  [4.20, 51.6, 7.0, 52.05, -8], [4.36, 52.05, 7.0, 52.2, -8], [4.50, 52.2, 7.0, 52.4, -8], // Netherlands, along the slanting coast
  [4.62, 52.4, 7.0, 52.7, -8], [4.74, 52.7, 7.0, 53.15, -8],
  [46.0, 36.2, 55.5, 48.5, -27.5],  // around the Caspian Sea
  [-117.5, 35.5, -116.0, 37.2, -90], // Death Valley
  [-116.5, 32.5, -115.0, 33.9, -70], // Salton Sea
  [87.5, 42.2, 90.5, 43.4, -155],   // Turpan
  [39.9, 13.0, 41.2, 14.0, -156], [39.9, 14.0, 40.7, 14.7, -156], [42.3, 11.6, 42.5, 11.8, -156], // Danakil, Lake Assal
  [26.0, 28.5, 29.8, 30.6, -134],   // Qattara
  [30.3, 29.2, 31.0, 29.6, -45],    // Fayoum
  [136.0, -30.0, 138.5, -27.3, -16], // Lake Eyre
];

/** The height below which ground at this place counts as water (0 almost everywhere). */
export function waterLevelAt(lonDeg, latDeg) {
  for (const [w, s, e, n, level] of BELOW_SEA) if (lonDeg > w && lonDeg < e && latDeg > s && latDeg < n) return level;
  return 0;
}

export const tileLon = (x, z) => (x / 2 ** z) * 360 - 180;
export const tileLat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

let canvas = null;
async function pixels(buffer) {
  const png = await readPng(buffer);
  if (png) return png;
  const img = await createImageBitmap(new Blob([buffer]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  canvas ||= new OffscreenCanvas(TILE_PX, TILE_PX);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  img.close();
  return { channels: 4, data: ctx.getImageData(0, 0, TILE_PX, TILE_PX).data };
}

/** The water level for each pixel of a tile, or null where it is 0 all over (almost everywhere). */
export function waterLevels(x, y, z) {
  const w = tileLon(x, z), e = tileLon(x + 1, z), n = tileLat(y, z), s = tileLat(y + 1, z);
  if (!BELOW_SEA.some(b => b[0] < e && b[2] > w && b[1] < n && b[3] > s)) return null;
  const out = new Float32Array(TILE_PX * TILE_PX);
  for (let j = 0; j < TILE_PX; j++) {
    const lat = tileLat(y + (j + 0.5) / TILE_PX, z);
    for (let i = 0; i < TILE_PX; i++) out[j * TILE_PX + i] = waterLevelAt(w + ((i + 0.5) / TILE_PX) * (e - w), lat);
  }
  return out;
}

/** PNG bytes → { heights: Float32Array(256×256), water: Uint8Array(256×256, 255 = water) }, north row first. */
export async function decodeElevation(buffer, x, y, z) {
  const { data: d, channels } = await pixels(buffer), levels = waterLevels(x, y, z);
  const heights = new Float32Array(TILE_PX * TILE_PX), water = new Uint8Array(TILE_PX * TILE_PX);
  for (let i = 0, p = 0; p < heights.length; i += channels, p++) {
    const h = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768, level = levels ? levels[p] : 0;
    const wet = h <= level;
    heights[p] = wet ? level : h;
    water[p] = wet ? 255 : 0;
  }
  if (z < 10) return { heights, water };
  return { heights: await levelRunways(heights, TILE_PX, tileLon(x, z), tileLat(y, z), tileLon(x + 1, z), tileLat(y + 1, z)), water };
}

/** Bilinear height at tile coordinates (0..1 from the west, 0..1 from the north). Edges are extrapolated
 *  half a pixel so neighbouring tiles meet at the same height. */
export function sampleHeight(heights, fx, fy) {
  const px = fx * TILE_PX - 0.5, py = fy * TILE_PX - 0.5;
  const x0 = Math.min(TILE_PX - 2, Math.max(0, Math.floor(px))), y0 = Math.min(TILE_PX - 2, Math.max(0, Math.floor(py)));
  const tx = px - x0, ty = py - y0, i = y0 * TILE_PX + x0;
  const a = heights[i] + (heights[i + 1] - heights[i]) * tx;
  const b = heights[i + TILE_PX] + (heights[i + TILE_PX + 1] - heights[i + TILE_PX]) * tx;
  return a + (b - a) * ty;
}
