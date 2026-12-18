// Distance culling for Ocean Drive detail props and palm crowns using local district camera coords.
import { QUALITY } from '../quality.js';

const RADIUS = {
  high: { detail: 210, cars: 280, palmNear: 160 },
  medium: { detail: 165, cars: 220, palmNear: 120 },
  low: { detail: 115, cars: 160, palmNear: 85 },
};
export const LOD = RADIUS[QUALITY.tier] ?? RADIUS.medium;

const items = [];
const hooks = [];
let lastX = NaN;
let lastZ = NaN;

export function resetLod() {
  items.length = 0;
  hooks.length = 0;
  lastX = NaN;
  lastZ = NaN;
}

export function registerLod(obj, z0, z1, kind) {
  items.push({ obj, z0: Math.min(z0, z1), z1: Math.max(z0, z1), r: LOD[kind] ?? LOD.detail });
}

export function registerLodHook(fn) {
  hooks.push(fn);
}

export function updateLod(localCamera) {
  const x = localCamera.position.x;
  const z = localCamera.position.z;
  if (Math.abs(z - lastZ) < 2 && Math.abs(x - lastX) < 4) return false;
  lastX = x;
  lastZ = z;
  const dx = Math.max(0, Math.abs(x) - 120);
  let changed = false;
  for (const it of items) {
    const dz = Math.max(0, it.z0 - z, z - it.z1);
    const v = Math.hypot(dx, dz) < it.r;
    if (it.obj.visible !== v) {
      it.obj.visible = v;
      changed = true;
    }
  }
  for (const fn of hooks) {
    if (fn(localCamera.position)) changed = true;
  }
  return changed;
}
