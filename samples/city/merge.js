// Data-driven multi-city merger: loads all baked city.json datasets in the repository, lays them out
// side-by-side from their actual bounding boxes (no overlap, no hardcoded building coordinates), clips
// each city's land polygons to its band so bays/waterfronts stay intact, connects adjacent road networks,
// and extracts real named landmarks for the minimap.
import { MAP_KEYS, validateMapData } from '@vibe/engine/world';

function computeBounds(data) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const grow = (p) => {
    if (!p) return;
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1];
    if (p[1] > maxZ) maxZ = p[1];
  };
  for (const b of data.buildings || []) for (const p of b?.p || []) grow(p);
  for (const r of data.roads || []) for (const p of r?.p || []) grow(p);
  if (!Number.isFinite(minX)) {
    const b = data.bounds || { minX: -800, maxX: 800, minZ: -800, maxZ: 800 };
    return { ...b };
  }
  return { minX, maxX, minZ, maxZ };
}

function shiftRing(ring, dx, dz) {
  if (!Array.isArray(ring)) return;
  for (const p of ring) {
    if (!p) continue;
    p[0] += dx;
    p[1] += dz;
  }
}

function shiftPoly(poly, dx, dz) {
  if (!poly) return;
  shiftRing(poly.p, dx, dz);
  if (Array.isArray(poly.hl)) for (const h of poly.hl) shiftRing(h, dx, dz);
}

// Clip a 2D [x, z] polygon against a vertical half-plane (side = 1 keeps x >= edge, side = -1 keeps x <= edge).
function clipHalfX(ring, edge, side) {
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const out = [];
  const inside = (p) => (side > 0 ? p[0] >= edge : p[0] <= edge);
  const intersect = (a, b) => {
    const dx = b[0] - a[0];
    const t = Math.abs(dx) < 1e-9 ? 0.5 : (edge - a[0]) / dx;
    return [edge, a[1] + (b[1] - a[1]) * t];
  };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[(i + ring.length - 1) % ring.length];
    const b = ring[i];
    const inA = inside(a), inB = inside(b);
    if (inB) {
      if (!inA) out.push(intersect(a, b));
      out.push([b[0], b[1]]);
    } else if (inA) {
      out.push(intersect(a, b));
    }
  }
  return out;
}

function ringAreaAbs(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) * 0.5;
}

function clipRingBandX(ring, minX, maxX) {
  let r = ring.map((p) => [p[0], p[1]]);
  if (Number.isFinite(minX)) r = clipHalfX(r, minX, 1);
  if (Number.isFinite(maxX) && r.length >= 3) r = clipHalfX(r, maxX, -1);
  return r.length >= 3 && ringAreaAbs(r) > 10 ? r : null;
}

function nearestRoadPoint(roads, targetX, targetZ, preferEdge) {
  let best = null, bestScore = Infinity;
  for (const r of roads) {
    if (!r || !r.p || r.p.length < 2 || /^(footway|path|steps|cycleway|service)$/.test(r.c || '')) continue;
    for (const p of r.p) {
      const d = Math.hypot(p[0] - targetX, p[1] - targetZ);
      const edgeBias = preferEdge === 'east' ? -p[0] * 0.25 : p[0] * 0.25;
      const score = d + edgeBias;
      if (score < bestScore) { bestScore = score; best = [p[0], p[1]]; }
    }
  }
  return best;
}

function categoryStyle(t, h) {
  const k = (t || '').toLowerCase();
  if (/hotel|motel|hostel/.test(k)) return { color: '#2563eb', group: 'hotel' };
  if (/commercial|retail|shop|supermarket|mall|theatre|cinema/.test(k)) return { color: '#f59e0b', group: 'commercial' };
  if (/apartments|residential|house|terrace|dormitory/.test(k)) return { color: '#7c3aed', group: 'residential' };
  if (/church|synagogue|school|college|university|hospital|public|civic|fire_station/.test(k)) return { color: '#10b981', group: 'civic' };
  if (/office|transportation|train_station/.test(k) || h >= 85) return { color: '#0ea5e9', group: 'tower' };
  return { color: '#1f2937', group: 'landmark' };
}

function extractLandmarks(buildings, parks, districts) {
  const cands = [];
  for (const b of buildings) {
    if (!b || !b.n || !b.p || b.p.length < 3 || b.lod) continue;
    let cx = 0, cz = 0;
    for (const p of b.p) { cx += p[0]; cz += p[1]; }
    cx /= b.p.length; cz /= b.p.length;
    const h = b.h || 10;
    const st = categoryStyle(b.t, h);
    const score = h + (st.group === 'hotel' || st.group === 'civic' ? 40 : st.group === 'commercial' ? 20 : 0);
    cands.push({ name: b.n, x: cx, z: cz, h, color: st.color, group: st.group, score, district: b._district || 'default' });
  }
  for (const pk of parks || []) {
    if (!pk || !pk.p || pk.p.length < 3) continue;
    let cx = 0, cz = 0;
    for (const p of pk.p) { cx += p[0]; cz += p[1]; }
    cx /= pk.p.length; cz /= pk.p.length;
    const area = ringAreaAbs(pk.p);
    if (area > 6000) cands.push({ name: pk.n || 'Park', x: cx, z: cz, h: 0, color: '#14b8a6', group: 'park', score: 55 + Math.min(60, area / 1000), district: pk._district || 'park' });
  }
  cands.sort((a, b) => b.score - a.score);

  // Pick evenly across districts first, then fill remaining slots by score
  const chosen = [];
  const minSep = 220;
  const perDistrict = Math.max(8, Math.floor(24 / Math.max(1, districts.length)));
  for (const d of districts) {
    let count = 0;
    for (const c of cands) {
      if (c.district !== d.id) continue;
      if (chosen.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < minSep)) continue;
      chosen.push(c);
      if (++count >= perDistrict) break;
    }
  }
  for (const c of cands) {
    if (chosen.length >= 28) break;
    if (chosen.includes(c)) continue;
    if (chosen.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < minSep)) continue;
    chosen.push(c);
  }
  return chosen;
}

async function fetchJsonWithProgress(url, onChunk) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: HTTP ${res.status}`);
  onChunk?.(0.5);
  const data = await res.json();
  onChunk?.(1);
  return data;
}

/**
 * Fetch and merge all configured city maps into one unified city.json + district metadata.
 * @param {Array<{ id: string, name: string, url: string, prepare?: (data: any) => any, buildingStyle?: (b: any) => void }>} sources
 * @param {(fraction: number, label?: string) => void} [onProgress]
 */
export async function loadAndMergeCities(sources, onProgress) {
  const frac = new Array(sources.length).fill(0);
  const report = () => {
    if (!onProgress) return;
    const sum = frac.reduce((a, b) => a + b, 0);
    onProgress(sources.length ? sum / sources.length : 1, 'Loading city maps');
  };

  const loaded = await Promise.all(sources.map(async (src, idx) => {
    const raw = await fetchJsonWithProgress(src.url, (p) => {
      frac[idx] = p * 0.8;
      report();
    });
    let data = validateMapData(raw);
    if (src.prepare) data = src.prepare(data) || data;
    for (const k of MAP_KEYS) if (!Array.isArray(data[k])) data[k] = [];
    const bounds = computeBounds(data);
    frac[idx] = 1;
    report();
    return { ...src, data, bounds, width: bounds.maxX - bounds.minX, depth: bounds.maxZ - bounds.minZ };
  }));

  const GAP = 90;
  const totalWidth = loaded.reduce((s, c) => s + c.width, 0) + GAP * Math.max(0, loaded.length - 1);
  let cursorX = -totalWidth / 2;

  const merged = {
    v: 1,
    source: loaded.map((c) => c.id).join('+'),
    center: loaded[0]?.data?.center || { lat: 0, lon: 0 },
    size: Math.round(totalWidth),
    outer: Math.max(9000, Math.ceil((totalWidth + 2400) / 500) * 500),
    bounds: { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity },
  };
  for (const k of MAP_KEYS) merged[k] = [];

  const districts = [];
  const bandSeams = [];

  // Compute each city's X shift from its real bounding box
  for (let i = 0; i < loaded.length; i++) {
    const city = loaded[i];
    const b = city.bounds;
    const dx = cursorX - b.minX;
    const dz = -((b.minZ + b.maxZ) / 2);
    const shiftedBounds = { minX: b.minX + dx, maxX: b.maxX + dx, minZ: b.minZ + dz, maxZ: b.maxZ + dz };
    districts.push({ id: city.id, name: city.name, dx, dz, bounds: shiftedBounds, center: { x: (shiftedBounds.minX + shiftedBounds.maxX) / 2, z: 0 } });
    if (i > 0) bandSeams.push((districts[i - 1].bounds.maxX + shiftedBounds.minX) / 2);
    cursorX += city.width + GAP;
  }

  // Shift and merge every feature layer
  for (let i = 0; i < loaded.length; i++) {
    const city = loaded[i];
    const { dx, dz } = districts[i];
    const bandMinX = i === 0 ? -Infinity : bandSeams[i - 1];
    const bandMaxX = i === loaded.length - 1 ? Infinity : bandSeams[i];
    const d = city.data;

    for (const b of d.buildings) {
      if (!b || !b.p || b.p.length < 3) continue;
      shiftPoly(b, dx, dz);
      b._district = city.id;
      if (city.buildingStyle) city.buildingStyle(b);
      merged.buildings.push(b);
    }
    for (const r of d.roads) {
      if (!r || !r.p) continue;
      shiftRing(r.p, dx, dz);
      r._district = city.id;
      merged.roads.push(r);
    }
    for (const key of ['water', 'piers', 'parks', 'parking', 'plazas']) {
      for (const poly of d[key]) {
        if (!poly) continue;
        shiftPoly(poly, dx, dz);
        merged[key].push(poly);
      }
    }
    for (const L of d.land) {
      if (!L || !L.p) continue;
      shiftPoly(L, dx, dz);
      const clipped = clipRingBandX(L.p, bandMinX, bandMaxX);
      if (clipped) merged.land.push({ p: clipped });
    }
    for (const rl of d.rail) {
      if (!rl || !rl.p) continue;
      shiftRing(rl.p, dx, dz);
      merged.rail.push(rl);
    }
    for (const key of ['trees', 'signals', 'lamps']) {
      for (const pt of d[key]) {
        if (!pt) continue;
        pt[0] += dx; pt[1] += dz;
        merged[key].push(pt);
      }
    }
  }

  // Connect adjacent districts across the seam with a real road link
  for (let i = 0; i < districts.length - 1; i++) {
    const left = districts[i], right = districts[i + 1];
    const seamX = bandSeams[i];
    const leftRoads = merged.roads.filter((r) => r._district === left.id);
    const rightRoads = merged.roads.filter((r) => r._district === right.id);
    const pA = nearestRoadPoint(leftRoads, seamX, 0, 'east');
    const pB = nearestRoadPoint(rightRoads, seamX, 0, 'west');
    if (pA && pB) {
      merged.roads.push({ p: [pA, [seamX, (pA[1] + pB[1]) / 2], pB], c: 'primary', l: 4, n: `${left.name} – ${right.name} Link` });
    }
  }

  merged.bounds = computeBounds(merged);
  const landmarks = extractLandmarks(merged.buildings, merged.parks, districts);
  return { map: merged, districts, landmarks };
}
