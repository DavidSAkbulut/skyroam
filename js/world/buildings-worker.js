// One map tile of buildings: OpenStreetMap footprints (OpenFreeMap vector tiles) extruded to 3D, standing on
// the real ground, with the satellite picture draped over the roofs. Mosques get domes and minarets.
import earcut from 'https://cdn.jsdelivr.net/npm/earcut@3.0.1/+esm';
import { ELEVATION_URL, decodeElevation, sampleHeight, tileLat, tileLon } from './elevation.js';
import { readTile } from './mvt.js';
import { KIND, Mesh } from './mesh.js';

const R = 6378137, D2R = Math.PI / 180;
const get = async (url, as) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r[as](); };
const hash = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

function areaOf(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}

function inside([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Tile rings (y down) → polygons in metres east/north of the tile's north-west corner, outer ring first. */
function polygons(feature, scale) {
  const out = [];
  for (const raw of feature.rings) {
    const ring = raw.map(([x, y]) => [x * scale, -y * scale]);
    const [a, b] = [ring[0], ring[ring.length - 1]];
    if (ring.length > 3 && a[0] === b[0] && a[1] === b[1]) ring.pop();
    if (ring.length < 3) continue;
    // MVT outer rings are clockwise on screen (y down), so negative once y points north
    if (areaOf(raw) > 0) out.push([ring]); else if (out.length) out[out.length - 1].push(ring);
  }
  return out;
}

/** OSM often has no height (the tiles then say 5 m): guess one from the size and how built-up the tile is. */
function heightOf(tags, area, seed, urban) {
  const h = Number(tags.render_height) || 5;
  if (h !== 5) return h;
  if (area < 45) return 3.2;
  const floors = urban ? (area < 700 ? 3 + Math.floor(seed * 4) : 2 + Math.floor(seed * 3)) : 1 + Math.floor(seed * 2.2);
  return floors * 3.1 + 0.8;
}

function addBuilding(mesh, rings, ground, base, h, seed, kind, uv, hip) {
  const top = ground + h, foot = base > 0 ? ground + base : ground - 6;
  for (const ring of rings) {
    let run = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05) continue;
      const n = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len, 0]; // outward for counter-clockwise rings
      const k = mesh.vertex([a[0], a[1], foot], n, run, foot - ground, seed, kind);
      mesh.vertex([b[0], b[1], foot], n, run + len, foot - ground, seed, kind);
      mesh.vertex([b[0], b[1], top], n, run + len, h, seed, kind);
      mesh.vertex([a[0], a[1], top], n, run, h, seed, kind);
      mesh.quad(k, k + 1, k + 2, k + 3);
      run += len;
    }
  }
  if (hip) { // a low pitched roof
    const ring = rings[0], c = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]);
    const apex = [c[0], c[1], top + hip];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], ex = b[0] - a[0], ey = b[1] - a[1], fx = c[0] - a[0], fy = c[1] - a[1];
      const n = [ey * hip, -ex * hip, ex * fy - ey * fx], l = Math.hypot(...n) || 1, nn = n.map(v => v / l);
      const k = mesh.vertex([a[0], a[1], top], nn, ...uv(a), seed, KIND.ROOF);
      mesh.vertex([b[0], b[1], top], nn, ...uv(b), seed, KIND.ROOF); mesh.vertex(apex, nn, ...uv(c), seed, KIND.ROOF);
      mesh.idx.push(k, k + 1, k + 2);
    }
    return;
  }
  const flat = [], holes = [], first = mesh.n;
  rings.forEach((ring, r) => { if (r) holes.push(flat.length / 2); for (const p of ring) { flat.push(p[0], p[1]); mesh.vertex([p[0], p[1], top], [0, 0, 1], ...uv(p), seed, KIND.ROOF); } });
  const tri = earcut(flat, holes);
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]];
    const up = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2]) > 0;
    mesh.idx.push(first + a, first + (up ? b : c), first + (up ? c : b));
  }
}

function addMosque(mesh, ring, ground, area, seed) {
  const c = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]);
  const size = Math.sqrt(area), body = Math.min(24, 5 + size * 0.28), r = Math.min(16, size * 0.3);
  mesh.tube(c[0], c[1], ground + body - 1, ground + body + r * 0.3, r * 1.04, r, 16, seed, KIND.STONE);
  mesh.dome(c[0], c[1], ground + body + r * 0.3, r, seed, KIND.LEAD);
  const count = area > 3000 ? 4 : area > 1100 ? 2 : 1, tall = Math.min(68, 20 + size * 0.75), w = Math.min(2, 0.8 + size * 0.018);
  // minarets stand at the corners farthest from the middle, spread around it
  const corners = [...ring].sort((a, b) => Math.hypot(b[0] - c[0], b[1] - c[1]) - Math.hypot(a[0] - c[0], a[1] - c[1]));
  const used = [];
  for (const p of corners) {
    if (used.length === count) break;
    if (used.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < size * 0.45)) continue;
    used.push(p);
    mesh.tube(p[0], p[1], ground - 4, ground + tall * 0.8, w, w * 0.85, 10, seed, KIND.STONE);
    mesh.tube(p[0], p[1], ground + tall * 0.62, ground + tall * 0.645, w * 1.6, w * 1.6, 10, seed, KIND.STONE);
    mesh.tube(p[0], p[1], ground + tall * 0.8, ground + tall, w * 0.95, 0.05, 10, seed, KIND.LEAD);
  }
  return body;
}

/** The satellite picture of the whole tile, stitched from deeper map tiles, as a JPEG. */
async function roofImage(url, x, y, z, zoom) {
  const n = 2 ** (zoom - z), px = 256, canvas = new OffscreenCanvas(n * px, n * px), ctx = canvas.getContext('2d');
  ctx.fillStyle = '#8a8378'; ctx.fillRect(0, 0, n * px, n * px);
  await Promise.all(Array.from({ length: n * n }, async (_, i) => {
    const cx = i % n, cy = Math.floor(i / n);
    try {
      const img = await createImageBitmap(await get(url.replace('{z}', zoom).replace('{x}', x * n + cx).replace('{y}', y * n + cy), 'blob'));
      ctx.drawImage(img, cx * px, cy * px); img.close();
    } catch { /* that part keeps the plain roof colour */ }
  }));
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 })).arrayBuffer());
}

async function build({ x, y, z, tilesUrl, imageryUrl, detail }) {
  const at = u => u.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  const [pbf, png] = await Promise.all([get(at(tilesUrl), 'arrayBuffer'), get(at(ELEVATION_URL), 'arrayBuffer')]);
  const layers = readTile(new Uint8Array(pbf), ['building', 'poi']);
  if (!layers.building) return { empty: true };
  const { heights } = await decodeElevation(png, x, y, z);
  const { extent, features } = layers.building;
  const size = ((2 * Math.PI * R) / 2 ** z) * Math.cos(tileLat(y + 0.5, z) * D2R), scale = size / extent;
  const uv = p => [p[0] / size, -p[1] / size];
  const groundAt = p => sampleHeight(heights, Math.min(1, Math.max(0, p[0] / size)), Math.min(1, Math.max(0, -p[1] / size)));
  const urban = features.length > 900;
  const mosques = (layers.poi?.features || []).filter(f => f.tags.subclass === 'muslim' || (f.tags.class === 'place_of_worship' && f.tags.subclass === 'mosque')).map(f => [f.rings[0][0][0] * scale, -f.rings[0][0][1] * scale]);
  const mesh = new Mesh();
  let count = 0;
  for (const f of features) {
    if (f.type !== 3 || f.tags.hide_3d) continue;
    for (const rings of polygons(f, scale)) {
      const outer = rings[0], c = outer.reduce((s, p) => [s[0] + p[0] / outer.length, s[1] + p[1] / outer.length], [0, 0]);
      if (c[0] < 0 || c[0] >= size || c[1] > 0 || c[1] <= -size) continue; // belongs to the neighbouring tile
      // tile units are ~0.45 m: walls run counter-clockwise seen from above
      if (areaOf(outer) < 0) outer.reverse();
      for (const hole of rings.slice(1)) if (areaOf(hole) > 0) hole.reverse();
      const area = Math.abs(areaOf(outer)), seed = hash(Math.round(c[0]) * 0.37 + Math.round(c[1]) * 1.91 + x + y);
      let h = heightOf(f.tags, area, seed, urban);
      if (area < 12 || (!detail && area < 170 && h < 16)) continue;
      const ground = groundAt(c), base = Number(f.tags.render_min_height) || 0;
      const isMosque = area > 160 && h < 60 && mosques.some(m => inside(m, outer));
      if (isMosque) h = addMosque(mesh, outer, ground, area, seed);
      const kind = isMosque ? KIND.STONE : h > 70 || (h > 38 && seed > 0.6) ? KIND.GLASS : KIND.WALL;
      const hip = !isMosque && rings.length === 1 && outer.length === 4 && h < 24 && area < 420 && seed < 0.72 ? Math.min(3.2, Math.sqrt(area) * 0.17) : 0;
      addBuilding(mesh, rings, ground, base, h, seed, kind, uv, hip);
      count++;
    }
  }
  if (!count) return { empty: true };
  const glb = mesh.toGlb(await roofImage(imageryUrl, x, y, z, detail ? 16 : 15));
  return { glb, count, vertices: mesh.n, west: tileLon(x, z), north: tileLat(y, z) };
}

onmessage = async e => {
  const { id } = e.data;
  try { const r = await build(e.data); postMessage({ id, ...r }, r.glb ? [r.glb.buffer] : []); }
  catch (err) { postMessage({ id, error: String(err) }); }
};
