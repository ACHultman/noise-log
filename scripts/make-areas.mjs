// Turns the City of Vancouver's local area boundaries into small SVG paths for the map screen.
// Run: node scripts/make-areas.mjs
// Reads data/vancouver/local-area-boundary.geojson and writes src/app/crowd/areas-geo.ts.
// CI runs it and fails if the checked-in file differs.
import { readFileSync, writeFileSync } from 'node:fs';

const inPath = new URL('../data/vancouver/local-area-boundary.geojson', import.meta.url).pathname;
const outPath = new URL('../src/app/crowd/areas-geo.ts', import.meta.url).pathname;
// The day the boundary file was downloaded. The City says these boundaries do not change.
const RETRIEVED = '2026-12-24';
const TOL = 1.5; // viewBox units (1000 units = map width)
const WIDTH = 1000;

const gj = JSON.parse(readFileSync(inPath, 'utf8'));
if (gj.type !== 'FeatureCollection' || !Array.isArray(gj.features))
  throw new Error('not a FeatureCollection');

// --- collect polygons (array of rings) per feature
const polysOf = (g) =>
  g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
let minLon = Infinity,
  maxLon = -Infinity,
  minLat = Infinity,
  maxLat = -Infinity;
for (const f of gj.features)
  for (const poly of polysOf(f.geometry))
    for (const ring of poly)
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }

// --- equirectangular projection about the bbox centre, y down
const lat0 = (minLat + maxLat) / 2;
const k = Math.cos((lat0 * Math.PI) / 180);
const scale = WIDTH / ((maxLon - minLon) * k);
const HEIGHT = Math.round((maxLat - minLat) * scale * 10) / 10;
const project = ([lon, lat]) => [(lon - minLon) * k * scale, (maxLat - lat) * scale];
const metresPerUnit = ((((maxLon - minLon) * k * Math.PI) / 180) * 6371008.8) / WIDTH;

// --- Douglas-Peucker
function segDist2(p, a, b) {
  let x = a[0],
    y = a[1],
    dx = b[0] - x,
    dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b[0];
      y = b[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p[0] - x;
  dy = p[1] - y;
  return dx * dx + dy * dy;
}
function dpLine(pts, tol) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1,
      bd = t2;
    for (let i = a + 1; i < b; i++) {
      const d = segDist2(pts[i], pts[a], pts[b]);
      if (d > bd) {
        bd = d;
        best = i;
      }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyRing(ring, tol) {
  // open the ring (drop duplicate closing point)
  let pts = ring.slice();
  const f = pts[0],
    l = pts[pts.length - 1];
  if (pts.length > 1 && f[0] === l[0] && f[1] === l[1]) pts.pop();
  if (pts.length <= 4) return pts;
  // split at the vertex farthest from vertex 0 so both halves have fixed ends
  let far = 0,
    fd = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const a = dpLine(pts.slice(0, far + 1), tol);
  const b = dpLine(pts.slice(far).concat([pts[0]]), tol);
  const out = a.concat(b.slice(1, -1));
  return out.length >= 3 ? out : pts;
}

// --- geometry helpers for label placement
function inRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  return inside;
}
const inPoly = (p, poly) => inRing(p, poly[0]) && !poly.slice(1).some((h) => inRing(p, h));
function edgeDist(p, poly) {
  let m = Infinity;
  for (const ring of poly)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
      m = Math.min(m, segDist2(p, ring[i], ring[j]));
  return Math.sqrt(m);
}
const ringArea = (r) => {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return Math.abs(s / 2);
};
// polylabel-like: grid search for the interior point farthest from any edge, then refine
function labelPoint(poly) {
  const xs = poly[0].map((p) => p[0]),
    ys = poly[0].map((p) => p[1]);
  let x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  let best = null,
    bd = -1;
  for (let pass = 0; pass < 4; pass++) {
    const N = 24,
      sx = (x1 - x0) / N,
      sy = (y1 - y0) / N;
    for (let i = 0; i <= N; i++)
      for (let j = 0; j <= N; j++) {
        const p = [x0 + i * sx, y0 + j * sy];
        if (!inPoly(p, poly)) continue;
        const d = edgeDist(p, poly);
        if (d > bd) {
          bd = d;
          best = p;
        }
      }
    if (!best) break;
    x0 = best[0] - sx;
    x1 = best[0] + sx;
    y0 = best[1] - sy;
    y1 = best[1] + sy;
  }
  return { point: best, clearance: bd };
}

const r1 = (n) => Math.round(n * 10) / 10;
const fmt = (n) => String(r1(n));

let ptsIn = 0,
  ptsOut = 0;
const areas = gj.features
  .map((f) => {
    const name = f.properties && f.properties.name;
    if (typeof name !== 'string' || !name) throw new Error('feature without name');
    let path = '',
      nIn = 0,
      nOut = 0,
      biggest = null,
      bigA = -1;
    for (const poly of polysOf(f.geometry)) {
      const sPoly = [];
      for (const ring of poly) {
        const proj = ring.map(project);
        nIn += proj.length - 1;
        // round first, then drop consecutive duplicates created by rounding
        const s = simplifyRing(proj, TOL)
          .map(([x, y]) => [r1(x), r1(y)])
          .filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
        if (s.length < 3) continue;
        nOut += s.length;
        sPoly.push(s);
        path += 'M' + s.map((p) => fmt(p[0]) + ',' + fmt(p[1])).join('L') + 'Z';
      }
      if (sPoly.length) {
        const a = ringArea(sPoly[0]);
        if (a > bigA) {
          bigA = a;
          biggest = sPoly;
        }
      }
    }
    if (!biggest) throw new Error('no geometry for ' + name);
    const lp = labelPoint(biggest);
    if (!lp.point || !inPoly(lp.point, biggest))
      throw new Error('no interior label point for ' + name);
    ptsIn += nIn;
    ptsOut += nOut;
    return {
      name,
      path,
      labelX: r1(lp.point[0]),
      labelY: r1(lp.point[1]),
      _n: [nIn, nOut],
      _c: lp.clearance,
    };
  })
  .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

const out = {
  viewBox: [0, 0, WIDTH, HEIGHT],
  source: {
    dataset: 'Local area boundary',
    datasetId: 'local-area-boundary',
    publisher: 'City of Vancouver',
    url: 'https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/local-area-boundary/exports/geojson',
    page: 'https://opendata.vancouver.ca/explore/dataset/local-area-boundary/information/',
    licence: 'Open Government Licence – Vancouver',
    licenceUrl: 'https://opendata.vancouver.ca/pages/licence/',
    attribution: 'Contains information licensed under the Open Government Licence – Vancouver.',
    datasetModified: '2023-06-24',
    retrieved: RETRIEVED,
    crs: 'WGS84 lon/lat (GeoJSON default) projected equirectangular about lat ' + lat0.toFixed(4),
    bbox: [minLon, minLat, maxLon, maxLat],
    metresPerUnit: Math.round(metresPerUnit * 100) / 100,
    simplification: `Douglas-Peucker, tolerance ${TOL} units, coordinates rounded to 0.1`,
  },
  areas: areas.map(({ name, path, labelX, labelY }) => ({ name, path, labelX, labelY })),
};
writeFileSync(
  outPath,
  `// Generated by scripts/make-areas.mjs from data/vancouver/local-area-boundary.geojson. Do not edit.
// ${out.source.attribution}
export const AREAS_GEO = ${JSON.stringify(out, null, 2)} as const;
`,
);
console.log(`areas-geo.ts: ${areas.length} areas, ${ptsIn} points reduced to ${ptsOut}`);
