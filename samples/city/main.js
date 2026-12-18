// Fullscreen daytime multi-city explorer: opens directly into a real-time loading screen,
// combines Midtown NYC, Miami Beach, and Ocean Drive (with its real Art Deco hotels, coastal palms,
// beach, Atlantic ocean, seabirds, parked fleet, hero convertible, and live traffic) into one connected
// daytime world paired with the circular radar, touch move controls, and 3-district quick navigation.
import * as THREE from 'three';
import { Engine, resolveQuality } from '@vibe/engine/core';
import { TextureSets } from '@vibe/engine/render';
import { InputMap } from '@vibe/engine/input';
import { FreeFlyRig, freeFlyActions } from '@vibe/engine/camera';
import { MapWorld } from '@vibe/engine/world';
import { injectStyle, UIDom } from '@vibe/engine/ui';
import { prepareMiamiData } from '../miami-drive/world.js';
import { buildCrowns } from '../nyc-night/crowns.js';
import { buildRooftops } from '../nyc-night/rooftops.js';
import { loadAndMergeCities } from './merge.js';
import { loadOceanDriveDistrict } from './ocean-drive.js';
import { preloadCars } from '../ocean-drive/world/cars-glb.js';
import { CityRadar } from './minimap.js';
import { initCityPWA } from './pwa.js';
import { CityLoader, nextFrame } from './loading.js';
import { CityMoveControls } from './controls.js';

const BASE = import.meta.env.BASE_URL;

const Q = resolveQuality({
  storageKey: 'vibe.quality.city',
  overrides: {
    desktop: {
      engine: { maxPixelRatio: 1.5, adaptiveResolution: true },
      shadows: { cascades: 2, kernel: 'fast', nearMapSize: 1024, farInterval: 4 },
      postfx: { gbuffer: false, aa: 'fxaa', msaa: 0, ssr: false, volumetric: false, motionBlur: 0 },
      passes: { ao: false, bloom: false },
    },
    mobile: {
      engine: { maxPixelRatio: 1.0, adaptiveResolution: true },
      shadows: { cascades: 1, kernel: 'fast', singleMapSize: 512 },
      postfx: { gbuffer: false, aa: 'fxaa', msaa: 0, ssr: false, volumetric: false, motionBlur: 0 },
      passes: { ao: false, bloom: false },
    },
  },
});
const S = Q.settings;
const DESK = Q.tier === 'desktop';

const NAV_CSS = `
.city-nav-bar{
  position:fixed;
  top:calc(max(16px,env(safe-area-inset-top)) + 166px);
  left:max(16px,env(safe-area-inset-left));
  z-index:21;
  display:flex;
  gap:4px;
  padding:4px;
  border-radius:12px;
  background:rgba(15,23,42,.62);
  border:1px solid rgba(255,255,255,.32);
  box-shadow:0 8px 24px rgba(0,0,0,.35);
  backdrop-filter:blur(10px);
  -webkit-backdrop-filter:blur(10px);
  user-select:none;
  -webkit-user-select:none;
}
.city-nav-btn{
  border:0;
  border-radius:8px;
  padding:6px 10px;
  background:transparent;
  color:rgba(241,245,249,.86);
  font:600 12px/1.1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
  letter-spacing:.02em;
  cursor:pointer;
  transition:background .14s ease,color .14s ease;
  white-space:nowrap;
}
.city-nav-btn:hover{
  background:rgba(255,255,255,.14);
  color:#fff;
}
.city-nav-btn.is-active{
  background:rgba(56,189,248,.28);
  color:#7dd3fc;
  box-shadow:inset 0 0 0 1px rgba(125,211,252,.5);
}
@media (max-width:640px){
  .city-nav-bar{
    top:calc(max(10px,env(safe-area-inset-top)) + 132px);
    left:max(10px,env(safe-area-inset-left));
    padding:3px;
    gap:3px;
  }
  .city-nav-btn{
    padding:6px 8px;
    font-size:11px;
  }
}
`;

function createDistrictBar(vantages, onSelect) {
  injectStyle('city-nav-css', NAV_CSS);
  const { el } = UIDom;
  const bar = el('div', 'city-nav-bar', document.body);
  const buttons = new Map();
  for (const v of vantages) {
    const btn = el('button', 'city-nav-btn', bar);
    btn.type = 'button';
    btn.textContent = v.label;
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onSelect(v);
    });
    buttons.set(v.id, btn);
  }
  return {
    setActive(id) {
      for (const [k, btn] of buttons) btn.classList.toggle('is-active', k === id);
    },
  };
}

function createFlyInput(canvas) {
  const input = new InputMap({ pointerTarget: canvas });
  const base = freeFlyActions('freeFly.');
  base['freeFly.x'].bindings.push({ key: 'ArrowRight', value: 1 }, { key: 'ArrowLeft', value: -1 });
  base['freeFly.z'].bindings.push(
    { key: 'ArrowDown', value: 1 },
    { key: 'ArrowUp', value: -1 },
    { virtual: 'city.z', value: 1, alwaysOn: true },
  );
  for (const [name, def] of Object.entries(base)) input.define(name, def);
  return input;
}

function pickDistrictVantage(world, district, lookOffset = { x: 90, y: 14, z: -50 }) {
  const ox = world.offset.x, oz = world.offset.z;
  const ncx = district ? district.center.x - ox : 0;
  const ncz = district ? district.center.z - oz : 0;

  let sumX = 0, sumZ = 0, sumW = 0;
  for (const b of world.data.buildings) {
    if (!b || b.lod || !b.p || b.p.length < 3) continue;
    if (district && b._district !== district.id) continue;
    let bx = 0, bz = 0;
    for (const p of b.p) { bx += p[0]; bz += p[1]; }
    bx /= b.p.length; bz /= b.p.length;
    if (Math.hypot(bx - ncx, bz - ncz) > 480) continue;
    const h = b.h || 10;
    if (h < 18) continue;
    const w = h * h;
    sumX += bx * w; sumZ += bz * w; sumW += w;
  }
  const tx = sumW > 0 ? sumX / sumW : ncx + 40;
  const tz = sumW > 0 ? sumZ / sumW : ncz;

  const idealX = tx - 175, idealZ = tz + 145;
  let px = idealX, pz = idealZ, bestScore = Infinity;
  for (const r of world.data.roads) {
    if (!r || !r.p || r.p.length < 2 || /^(footway|path|steps|cycleway|service)$/.test(r.c || '')) continue;
    for (const pt of r.p) {
      if (Math.hypot(pt[0] - ncx, pt[1] - ncz) > 540) continue;
      const d = Math.hypot(pt[0] - tx, pt[1] - tz);
      if (d < 120 || d > 290) continue;
      const hits = world.colliders.query(pt[0], pt[1], 6, []);
      if (hits.some((c) => c.maxY > 4)) continue;
      const score = Math.hypot(pt[0] - idealX, pt[1] - idealZ);
      if (score < bestScore) { bestScore = score; px = pt[0]; pz = pt[1]; }
    }
  }

  const g = world.getGroundHeight(px, pz);
  let py = g + 26;
  const near = world.colliders.query(px, pz, 8, []);
  for (const c of near) if (c.maxY + 6 > py) py = Math.min(85, c.maxY + 6);

  return {
    pos: new THREE.Vector3(px, py, pz),
    target: new THREE.Vector3(tx + lookOffset.x, g + lookOffset.y, tz + lookOffset.z),
  };
}

function appendOceanDriveBridge(map, nycCenter, miamiDistrict, odOffsetX) {
  if (!miamiDistrict) return;
  const odMapX = odOffsetX + nycCenter.x;
  const miamiRoadsList = map.roads.filter((r) => r._district === 'miami' && r.p?.length >= 2);
  let miamiEastPt = null, bestScore = Infinity;
  for (const r of miamiRoadsList) {
    if (/^(footway|path|steps|cycleway|service)$/.test(r.c || '')) continue;
    for (const p of r.p) {
      const score = Math.abs(p[1] - nycCenter.z) - p[0] * 0.25;
      if (score < bestScore) { bestScore = score; miamiEastPt = p; }
    }
  }
  if (!miamiEastPt) return;
  const linkEnd = [odMapX - 395, nycCenter.z];
  map.roads.push({
    p: [
      [miamiEastPt[0], miamiEastPt[1]],
      [(miamiEastPt[0] + linkEnd[0]) * 0.5, (miamiEastPt[1] + linkEnd[1]) * 0.5],
      linkEnd,
    ],
    c: 'primary',
    l: 4,
    n: 'Miami Beach – Ocean Drive Bridge',
    _district: 'miami',
  });
}

async function boot() {
  const loader = new CityLoader();
  loader.set(0.03);
  initCityPWA();
  const carsPreload = preloadCars();
  const container = document.getElementById('app');
  const engine = new Engine({
    container,
    fixedHz: 120,
    maxSubsteps: 4,
    near: 0.25,
    far: DESK ? 9500 : 6500,
    fov: 60,
    overlay: false,
    renderer: { antialias: false },
    ...S.engine,
  });
  const { scene, camera, renderer } = engine;

  if (typeof ResizeObserver === 'function' && container) {
    const ro = new ResizeObserver(() => engine.resize());
    ro.observe(container);
  }

  TextureSets.configure({
    base: `${BASE}nyc/textures-512/`,
    manifestIds: true,
    basisPath: `${BASE}miami/basis/`,
  });
  if (DESK) TextureSets.configure({ maxAnisotropy: S.textures.anisotropy });

  try {
    await nextFrame();
    const { map, districts, landmarks } = await loadAndMergeCities([
      { id: 'nyc', name: 'Midtown NYC', url: `${BASE}nyc/map/city.json` },
      { id: 'miami', name: 'Miami Beach', url: `${BASE}miami/map/city.json`, prepare: prepareMiamiData },
    ], (f) => loader.set(0.04 + f * 0.14));

    const nycDistrict = districts.find((d) => d.id === 'nyc') || districts[0];
    const miamiDistrict = districts.find((d) => d.id === 'miami');
    const nycCenter = nycDistrict ? nycDistrict.center : { x: 0, z: 0 };
    const miamiWorldMaxX = miamiDistrict
      ? miamiDistrict.bounds.maxX - nycCenter.x
      : (map.bounds.maxX - nycCenter.x);
    const odOffsetX = Math.round(miamiWorldMaxX + 460);

    appendOceanDriveBridge(map, nycCenter, miamiDistrict, odOffsetX);

    const miamiRoads = new Set(map.roads.filter((r) => r._district === 'miami' && r.n).map((r) => r.n));
    const world = new MapWorld({
      scene,
      renderer,
      data: { map, farlandUrl: false },
      terrain: false,
      filler: false,
      timeOfDay: 'noon',
      atmosphere: {
        camera,
        shadows: S.shadows,
        maxCasterHeight: 420,
      },
      spawn: nycDistrict ? { at: { x: nycDistrict.center.x, z: nycDistrict.center.z, heading: 0 } } : undefined,
      buildings: {
        style: {
          oldProb: () => 0.35,
          victorianProb: () => 0.02,
          storeProb: { prewar: 0.9, other: 0.8, curtain: 0.75, anyType: true },
          storeDressing: false,
        },
      },
      props: {
        streets: {
          boulevard: () => true,
          lampStyle: (name) => (/^Ocean Drive$/.test(name) ? 'acorn' : null),
        },
      },
      vegetation: miamiRoads.size ? {
        rules: [{
          road: (name) => miamiRoads.has(name),
          species: 'palm',
          share: 0.86,
          other: 'round',
          radius: 40,
        }],
      } : undefined,
      traffic: false,
      streaming: {
        radius: DESK ? 1150 : 600,
        spawnRadius: DESK ? 360 : 220,
        fillerRadius: 0,
        keep: DESK ? 750 : 340,
        detailMargin: DESK ? 90 : 50,
        budgetMs: DESK ? 4 : 2,
        maxConcurrent: 2,
      },
      lights: false,
      physics: false,
      pbrSize: 256,
    });

    await world.load((f) => loader.set(0.18 + f * 0.46));
    world.trimMemory(renderer);
    await nextFrame();

    // Clip MapWorld's bay water east of Biscayne Bay so Ocean Drive's Atlantic sea and low sand beach render cleanly
    if (world.mat?.water) {
      const prevCompile = world.mat.water.onBeforeCompile;
      const prevKey = world.mat.water.customProgramCacheKey;
      const uOdCutX = { value: odOffsetX - 404 };
      world.mat.water.onBeforeCompile = (sh, r) => {
        prevCompile?.(sh, r);
        sh.uniforms.uOdCutX = uOdCutX;
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uOdCutX;')
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vWPos.x > uOdCutX && abs(vWPos.z) < 2800.0) discard;');
      };
      world.mat.water.customProgramCacheKey = () => `${prevKey ? prevKey() : 'bay'}-odcut`;
      world.mat.water.needsUpdate = true;
    }

    const oceanDrive = await loadOceanDriveDistrict({
      scene,
      renderer,
      offsetX: odOffsetX,
      carsPreload,
      onProgress: (f) => loader.set(0.64 + f * 0.28),
    });
    loader.set(0.93);
    await nextFrame();

    const nycVantage = pickDistrictVantage(world, nycDistrict, { x: 90, y: 14, z: -50 });
    const miamiVantage = miamiDistrict
      ? pickDistrictVantage(world, miamiDistrict, { x: 40, y: 8, z: -20 })
      : nycVantage;

    camera.position.copy(nycVantage.pos);
    camera.lookAt(nycVantage.target);
    camera.updateMatrixWorld();

    try {
      const localNycCenter = {
        x: nycCenter.x - world.offset.x,
        z: nycCenter.z - world.offset.z,
      };
      const crowns = buildCrowns({
        world,
        scene,
        center: localNycCenter,
        radius: DESK ? 900 : 550,
        max: DESK ? 110 : 50,
      });
      await nextFrame();
      buildRooftops({
        world,
        scene,
        center: localNycCenter,
        skip: crowns.crowned,
        radius: DESK ? 650 : 400,
        max: DESK ? 140 : 60,
        ac: 0,
      });
    } catch (e) {
      console.warn('[city] skyline rooftop detail skipped', e);
    }

    world.update(0, camera.position);
    oceanDrive.update(0, 0, camera);
    loader.set(0.95);
    await nextFrame();

    const flyInput = createFlyInput(renderer.domElement);
    const rig = new FreeFlyRig(camera, renderer.domElement, {
      input: flyInput,
      speed: 65,
      boost: 3.5,
      lookSpeed: DESK ? 0.0028 : 0.0042,
      damping: 8,
      minY: 2.0,
    });
    rig.activate();
    rig.update(0);
    const moveControls = new CityMoveControls({ input: flyInput, virtualName: 'city.z', parent: document.body });

    const minimapData = world.getMinimapData();
    minimapData.roads.push(...oceanDrive.roads);
    minimapData.roadClasses.push(...oceanDrive.roadClasses);
    minimapData.bounds = {
      minX: Math.min(minimapData.bounds.minX, oceanDrive.bounds.minX),
      maxX: Math.max(minimapData.bounds.maxX, oceanDrive.bounds.maxX),
      minZ: Math.min(minimapData.bounds.minZ, oceanDrive.bounds.minZ),
      maxZ: Math.max(minimapData.bounds.maxZ, oceanDrive.bounds.maxZ),
    };

    const worldLandmarks = [
      ...landmarks.map((lm) => ({
        ...lm,
        x: lm.x - world.offset.x,
        z: lm.z - world.offset.z,
      })),
      ...oceanDrive.landmarks,
    ];

    const radar = new CityRadar({
      parent: document.body,
      minimapData,
      landmarks: worldLandmarks,
    });
    const initHeading = ((-rig.yaw * 180) / Math.PI + 360) % 360;
    radar.update(0.016, camera.position.x, camera.position.z, initHeading);

    let elapsed = 0;
    const districtVantages = [
      { id: 'nyc', label: 'Midtown NYC', ...nycVantage },
      { id: 'miami', label: 'Miami Beach', ...miamiVantage },
      { id: 'ocean-drive', label: 'Ocean Drive', ...oceanDrive.startVantage },
    ];
    const miamiWorldMinX = miamiDistrict ? miamiDistrict.bounds.minX - world.offset.x : 800;
    const odWorldMinX = odOffsetX - 420;
    const districtBar = createDistrictBar(districtVantages, (v) => {
      camera.position.copy(v.pos);
      camera.lookAt(v.target);
      camera.updateMatrixWorld();
      rig.syncFromCamera();
      rig.velocity.set(0, 0, 0);
      world.update(0, camera.position);
      oceanDrive.update(0, elapsed, camera);
      districtBar.setActive(v.id);
    });
    districtBar.setActive('nyc');

    world.atmo.setFogMode('scene');
    engine.renderFn = (sc, cam) => {
      renderer.render(sc, cam);
      world.atmo.renderFlare(renderer, cam);
    };
    engine.onResize = (w, h, pr) => {
      world.setSize(Math.max(1, w), Math.max(1, h), pr);
    };
    world.setSize(Math.max(1, engine.size.width), Math.max(1, engine.size.height), engine.pixelRatio);

    let activeDistrict = 'nyc';
    engine.addSystem({
      earlyUpdate(dt) {
        moveControls.update();
        flyInput.update(dt);
      },
      update(dt) {
        elapsed += dt;
        rig.update(dt);
        const worldGround = world.getGroundHeight(camera.position.x, camera.position.z);
        const odGround = oceanDrive.getMinHeightAt(camera.position.x, camera.position.z);
        const minY = Math.max(worldGround, odGround) + 2;
        if (camera.position.y < minY) camera.position.y = minY;
        world.update(dt, camera.position);
        oceanDrive.update(dt, elapsed, camera);
        const headingDeg = ((-rig.yaw * 180) / Math.PI + 360) % 360;
        radar.update(dt, camera.position.x, camera.position.z, headingDeg);
        const nextDistrict = camera.position.x >= odWorldMinX
          ? 'ocean-drive'
          : camera.position.x >= miamiWorldMinX
            ? 'miami'
            : 'nyc';
        if (nextDistrict !== activeDistrict) {
          activeDistrict = nextDistrict;
          districtBar.setActive(activeDistrict);
        }
      },
    }, 'city-explorer');

    loader.set(0.97);
    await engine.warmUp({ frames: 1, systems: false, compile: false, timeout: 1500 });
    loader.set(0.99);
    engine.start();
    await loader.complete();
  } catch (err) {
    loader.dismiss();
    console.error('[city] boot failed', err);
    engine.showNotice(`Unable to initialize city scene: ${err && err.message ? err.message : String(err)}`, {
      button: 'Reload',
      onButton: () => location.reload(),
    });
  }
}

boot();
