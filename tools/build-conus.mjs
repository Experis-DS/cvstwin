// Extracts the contiguous-US outline and interior state borders from us-atlas into src/data/conus.json ([lng,lat] rings).
import { readFileSync, writeFileSync } from 'node:fs';
import * as topojson from 'topojson-client';
const states = JSON.parse(readFileSync(new URL('../node_modules/us-atlas/states-10m.json', import.meta.url)));
const EXCLUDE = new Set(['02', '15', '72', '78', '60', '66', '69']); // AK, HI, PR, VI, AS, GU, MP
const conus = { type: 'GeometryCollection', geometries: states.objects.states.geometries.filter((g) => !EXCLUDE.has(String(g.id))) };
const outer = topojson.mesh(states, conus, (a, b) => a === b); // exterior only
const inner = topojson.mesh(states, conus, (a, b) => a !== b); // interior borders only
const round = (c) => [Math.round(c[0] * 100) / 100, Math.round(c[1] * 100) / 100];
// Thin dense coastlines a little: keep every point on short lines, every 2nd on long ones.
const thin = (line) => (line.length > 400 ? line.filter((_, i) => i % 2 === 0 || i === line.length - 1) : line);
const outline = outer.coordinates.map((line) => thin(line).map(round));
const stateLines = inner.coordinates.map((line) => line.map(round));
// State polygons (thinned) for hit-testing and fit-to-state zoom; rings as [lng,lat].
const round1 = (c) => [Math.round(c[0] * 20) / 20, Math.round(c[1] * 20) / 20];
const thinRing = (ring) => (ring.length > 240 ? ring.filter((_, i) => i % 4 === 0) : ring.length > 90 ? ring.filter((_, i) => i % 2 === 0) : ring);
const statePolys = conus.geometries.map((g) => {
  const f = topojson.feature(states, g);
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  // outer rings only, drop islands smaller than 12 points
  const rings = polys.map((p) => p[0]).filter((r) => r.length >= 12).map((r) => thinRing(r).map(round1));
  let minLng = 180, minLat = 90, maxLng = -180, maxLat = -90;
  for (const r of rings) for (const [lng, lat] of r) { minLng = Math.min(minLng, lng); maxLng = Math.max(maxLng, lng); minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat); }
  return { id: String(g.id), name: g.properties.name, rings, bbox: [minLng, minLat, maxLng, maxLat] };
});
writeFileSync(new URL('../src/data/conus.json', import.meta.url), JSON.stringify({ outline, stateLines, states: statePolys }));
console.log('outline lines', outline.length, 'pts', outline.reduce((a, l) => a + l.length, 0), 'state lines', stateLines.length, 'pts', stateLines.reduce((a, l) => a + l.length, 0), 'states', statePolys.length, 'pts', statePolys.reduce((a, s) => a + s.rings.reduce((b, r) => b + r.length, 0), 0));
