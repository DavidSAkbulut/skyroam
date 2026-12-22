/* global Cesium */
// Real terrain for everyone, without a token: open elevation tiles as a Cesium terrain provider,
// with normals (hills are shaded by the sun) and a water mask (the sea moves and glitters).
import { ELEVATION_URL } from './elevation.js';
import { WorkerPool } from './worker-pool.js';

export const MAX_LEVEL = 14; // ~28 m between mesh points; the source data is no finer than this
const N = 65;

function gridIndices() {
  const out = new Uint16Array((N - 1) * (N - 1) * 6);
  let k = 0;
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = j * N + i, b = a + 1, c = a + N, d = c + 1; // row j is north of row j+1
    out.set([a, c, b, b, c, d], k); k += 6;
  }
  return out;
}

const edge = f => Uint16Array.from({ length: N }, (_, i) => f(i));
const EDGES = {
  westIndices: edge(i => (N - 1 - i) * N), eastIndices: edge(i => (N - 1 - i) * N + N - 1),
  southIndices: edge(i => (N - 1) * N + i), northIndices: edge(i => i),
};

export class OpenTerrainProvider {
  /** onDead: called when the browser can't run the terrain workers at all. */
  constructor(onDead) {
    this.tilingScheme = new Cesium.WebMercatorTilingScheme();
    this.errorEvent = new Cesium.Event();
    this.credit = new Cesium.Credit('Terrain: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Mapzen Terrain Tiles (AWS Open Data)</a>');
    this.hasWaterMask = true;
    this.hasVertexNormals = true;
    this.requestVertexNormals = true; // without this Cesium silently skips the sea material
    this.availability = new Cesium.TileAvailability(this.tilingScheme, MAX_LEVEL);
    for (let z = 0; z <= MAX_LEVEL; z++) this.availability.addAvailableTileRange(z, 0, 0, 2 ** z - 1, 2 ** z - 1);
    this._error0 = Cesium.TerrainProvider.getEstimatedLevelZeroGeometricErrorForAHeightmap(this.tilingScheme.ellipsoid, N, 1);
    this._indices = gridIndices();
    this._pool = new WorkerPool(new URL('./terrain-worker.js', import.meta.url), 3, { onDead });
  }

  getLevelMaximumGeometricError(level) { return this._error0 / 2 ** level; }
  getTileDataAvailable(x, y, level) { return level <= MAX_LEVEL; }
  loadTileDataAvailability() { return undefined; }

  requestTileGeometry(x, y, level, request) {
    const url = ELEVATION_URL.replace('{z}', level).replace('{x}', x).replace('{y}', y);
    const bytes = new Cesium.Resource({ url, request }).fetchArrayBuffer();
    return bytes && bytes.then(buffer => this._pool.run({ buffer, x, y, z: level }, [buffer])).then(m => this._data(m, x, y, level));
  }

  _data(m, x, y, level) {
    const rect = this.tilingScheme.tileXYToRectangle(x, y, level);
    const box = Cesium.OrientedBoundingBox.fromRectangle(rect, m.min, m.max, this.tilingScheme.ellipsoid);
    const sphere = Cesium.BoundingSphere.fromOrientedBoundingBox(box);
    const corners = [Cesium.Rectangle.southwest(rect), Cesium.Rectangle.southeast(rect), Cesium.Rectangle.northwest(rect), Cesium.Rectangle.northeast(rect), Cesium.Rectangle.center(rect)]
      .map(c => Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, m.max));
    const occluder = new Cesium.EllipsoidalOccluder(this.tilingScheme.ellipsoid, Cesium.Cartesian3.ZERO);
    const skirt = this.getLevelMaximumGeometricError(level) * 5;
    return new Cesium.QuantizedMeshTerrainData({
      quantizedVertices: m.q, indices: this._indices, encodedNormals: m.normals, waterMask: m.mask,
      minimumHeight: m.min, maximumHeight: m.max,
      boundingSphere: sphere, orientedBoundingBox: box,
      horizonOcclusionPoint: occluder.computeHorizonCullingPointPossiblyUnderEllipsoid(sphere.center, corners, m.min) || sphere.center,
      ...EDGES,
      westSkirtHeight: skirt, southSkirtHeight: skirt, eastSkirtHeight: skirt, northSkirtHeight: skirt,
      childTileMask: 15,
    });
  }
}
