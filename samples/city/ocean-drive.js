// Ocean Drive district loader for the unified daytime multi-city explorer:
// mounts all Art Deco hotels, back-row towers, street furniture, palm rows, white sand beach,
// surf sheet, Atlantic ocean, seabirds, parked fleet, hero convertible, and live street traffic
// in a world-translated group alongside Midtown NYC and Miami Beach.
import * as THREE from 'three';
import { setOdOrigin } from '../ocean-drive/sky.js';
import { resetLod, updateLod } from '../ocean-drive/world/lod.js';
import { buildPlaceholders } from '../ocean-drive/world/placeholders.js';
import { buildHotels, streetPlan } from '../ocean-drive/world/hotels.js';
import { buildPalms } from '../ocean-drive/world/palms.js';
import { buildStreet } from '../ocean-drive/world/street.js';
import { buildBeach } from '../ocean-drive/world/beach.js';
import { createSurf } from '../ocean-drive/world/surf.js';
import { createOcean } from '../ocean-drive/world/ocean.js';
import { createBirds } from '../ocean-drive/world/birds.js';
import { preloadCars, buildCarsGlb } from '../ocean-drive/world/cars-glb.js';
import { buildTraffic } from '../ocean-drive/world/traffic.js';
import {
  CAR, CROSS_STREETS, groundHeightOpen,
} from '../ocean-drive/world/layout.js';

const CROSS_WEST = -400;

const tick = () => new Promise((r) => setTimeout(r, 0));

function buildMinimapRoads(offsetX) {
  const roads = [];
  const roadClasses = [];

  // Ocean Drive (N-S promenade)
  roads.push([[offsetX, -960], [offsetX, 960]]);
  roadClasses.push('primary');

  // Back avenue along the western edge connecting cross streets
  roads.push([[offsetX + CROSS_WEST, -960], [offsetX + CROSS_WEST, 960]]);
  roadClasses.push('secondary');

  // Lummus Park promenade / boardwalk
  roads.push([[offsetX + 9.2, -960], [offsetX + 9.2, 960]]);
  roadClasses.push('footway');

  // Cross streets (5 ST through 14 PL, etc.)
  for (const c of CROSS_STREETS) {
    roads.push([[offsetX + CROSS_WEST, c.z], [offsetX + 9.2, c.z]]);
    roadClasses.push(c.far ? 'residential' : 'secondary');
  }

  return { roads, roadClasses };
}

function extractHotelLandmarks(offsetX) {
  const specs = streetPlan();
  const out = [];
  const minSep = 95;
  for (const s of specs) {
    if (!s || !s.name) continue;
    const zc = (s.z0 + s.z1) * 0.5;
    if (Math.abs(zc) > 600) continue;
    const wx = offsetX + s.fx;
    if (out.some((o) => Math.hypot(o.x - wx, o.z - zc) < minSep)) continue;
    out.push({
      name: s.name,
      x: wx,
      z: zc,
      h: Math.round((s.floors || 3) * 3.5),
      color: '#2563eb',
      group: 'hotel',
      district: 'ocean-drive',
    });
    if (out.length >= 14) break;
  }
  out.push({
    name: 'Lummus Park & Beach',
    x: offsetX + 46,
    z: 0,
    h: 0,
    color: '#14b8a6',
    group: 'park',
    district: 'ocean-drive',
  });
  return out;
}

export async function loadOceanDriveDistrict({ scene, renderer, offsetX, onProgress, carsPreload: extCarsPreload } = {}) {
  setOdOrigin(offsetX, 0);
  resetLod();

  const carsPreload = extCarsPreload || preloadCars();
  const root = new THREE.Group();
  root.name = 'ocean-drive-district';
  root.position.set(offsetX, 0, 0);
  scene.add(root);

  const P = (f, label) => {
    try { onProgress?.(f, label); } catch { /* ignore */ }
  };

  P(0.05, 'Building Ocean Drive blocks');
  buildPlaceholders(root);
  await tick();

  P(0.16, 'Building Art Deco hotels');
  await buildHotels(root, tick);
  await tick();

  P(0.45, 'Planting coastal palms');
  const palms = buildPalms(root);
  await tick();

  P(0.56, 'Building Ocean Drive street');
  buildStreet(root);
  await tick();

  P(0.66, 'Building beach and ocean surf');
  const surf = createSurf();
  const beach = buildBeach(root, surf);
  const ocean = createOcean(root, surf);
  const birds = createBirds(root, { beach, surf, shot: false });
  await tick();

  P(0.78, 'Loading Ocean Drive vehicles');
  await carsPreload;
  const cars = await buildCarsGlb(root, renderer, { worldScene: scene, enableMirror: false });
  await tick();

  P(0.92, 'Initializing street traffic');
  const traffic = buildTraffic(root, { kit: cars.traffic, shot: false });
  root.updateMatrixWorld(true);
  P(1, 'Ocean Drive ready');

  const localCam = new THREE.PerspectiveCamera(60, 1, 0.1, 5500);
  const { roads, roadClasses } = buildMinimapRoads(offsetX);
  const landmarks = extractHotelLandmarks(offsetX);

  let didInit = false;
  return {
    id: 'ocean-drive',
    name: 'Ocean Drive',
    root,
    offset: { x: offsetX, y: 0, z: 0 },
    bounds: {
      minX: offsetX + CROSS_WEST,
      maxX: offsetX + 220,
      minZ: -960,
      maxZ: 960,
    },
    roads,
    roadClasses,
    landmarks,
    startVantage: {
      pos: new THREE.Vector3(offsetX + 19, 10.5, 48),
      target: new THREE.Vector3(offsetX + CAR.x - 10, 4.8, -14),
    },
    getMinHeightAt(wx, wz) {
      const lx = wx - offsetX;
      if (lx < CROSS_WEST - 15 || lx > 2500 || Math.abs(wz) > 2500) return -Infinity;
      return groundHeightOpen(lx, wz);
    },
    update(dt, elapsedTime, camera) {
      if (camera && didInit) {
        const dx = camera.position.x - offsetX;
        const farCull = camera.position.x < offsetX - 2400;
        root.visible = !farCull;
        if (farCull) return;
        if (Math.abs(dx) > 1350 || Math.abs(camera.position.z) > 1600) return;
      }
      didInit = true;
      root.visible = true;
      surf.update(elapsedTime);
      palms.update(elapsedTime);
      if (camera) {
        localCam.fov = camera.fov;
        localCam.aspect = camera.aspect;
        localCam.near = camera.near;
        localCam.far = camera.far;
        localCam.position.set(camera.position.x - offsetX, camera.position.y, camera.position.z);
        localCam.quaternion.copy(camera.quaternion);
        localCam.projectionMatrix.copy(camera.projectionMatrix);
        localCam.updateMatrixWorld(true);
        localCam.matrixWorldInverse.copy(localCam.matrixWorld).invert();
        updateLod(localCam);
        beach.update(elapsedTime, localCam);
        ocean.update(elapsedTime, localCam);
        birds.update(dt, localCam);
        traffic.update(dt, { camera: localCam });
        const nearDrive = Math.abs(localCam.position.x) < 220 && Math.abs(localCam.position.z) < 420;
        cars.update(dt, [], camera, false, localCam.position, nearDrive);
      } else {
        beach.update(elapsedTime, null);
        ocean.update(elapsedTime, null);
      }
    },
  };
}
