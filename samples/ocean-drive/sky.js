// Bright daytime coastal lighting & sky helpers for Ocean Drive materials and water shaders.
// Harmonized with MapWorld's noon Atmosphere so Midtown NYC, Miami Beach, and Ocean Drive
// share one coherent bright Florida daytime sky with zero global ShaderChunk mutations.
import * as THREE from 'three';
import { QUALITY } from './quality.js';

export const OD_SUN_DEF = { azimuthDeg: 118, elevationDeg: 54 };

export function compassToNoonDir(azimuthDeg, elevationDeg, target = new THREE.Vector3()) {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return target.set(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    -Math.cos(az) * Math.cos(el),
  ).normalize();
}

export const sunDir = compassToNoonDir(OD_SUN_DEF.azimuthDeg, OD_SUN_DEF.elevationDeg, new THREE.Vector3());
export const SUN_COLOR = new THREE.Color().setRGB(1.0, 0.96, 0.90, THREE.LinearSRGBColorSpace);
export const SUN_INTENSITY = 2.4;
export const ENV_INTENSITY = 1.0;
export const FOG_DENSITY = 0.00028;

// Shared origin uniform so every Ocean Drive local-space shader aligns seamlessly regardless of X/Z offset
export const OD_ORIGIN_VEC = new THREE.Vector2(3580, 0);
export const OD_ORIGIN_UNIFORM = { value: OD_ORIGIN_VEC };

export function setOdOrigin(x, z = 0) {
  OD_ORIGIN_VEC.set(x, z);
}

export const SKY_BASE_GLSL = /* glsl */ `
#ifndef OD_SKY_DEFINED
#define OD_SKY_DEFINED 1
uniform vec2 uOdOrigin;
#define OD_ORIGIN uOdOrigin
const vec3 OD_SUN = vec3(${sunDir.x.toFixed(5)}, ${sunDir.y.toFixed(5)}, ${sunDir.z.toFixed(5)});
const vec3 OD_SUNCOL = vec3(1.0, 0.96, 0.90);
const float OD_SUN_I = 2.1;

float odSunSide(vec3 d) {
  vec2 ds = normalize(OD_SUN.xz + vec2(1e-5)), dd = normalize(d.xz + vec2(1e-5));
  return 0.5 + 0.5 * dot(dd, ds);
}

vec3 odSunGlow(float mu, float core, float scale) {
  mu = max(mu, 0.0);
  vec3 halo = vec3(1.0, 0.97, 0.90) * (0.28 * pow(mu, 18.0) + 0.14 * pow(mu, 4.0));
  vec3 glow = halo * (1.0 + scale * 0.8);
  return glow + vec3(1.0, 0.98, 0.93) * core * 1.4 * smoothstep(0.9993, 0.9999, mu);
}

vec3 odSkyBase(vec3 d, float glowScale) {
  float e = max(d.y, 0.0);
  float mu = dot(d, OD_SUN);
  // Crisp coastal daytime sky: bright horizon haze blending into rich zenith cerulean
  vec3 horizon = mix(vec3(0.56, 0.77, 0.96), vec3(0.66, 0.83, 0.97), odSunSide(d));
  vec3 zenith = vec3(0.20, 0.48, 0.85);
  vec3 mid = vec3(0.36, 0.64, 0.92);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.28, e));
  col = mix(col, zenith, smoothstep(0.22, 0.85, e));
  return col + odSunGlow(mu, 0.35, glowScale);
}

vec3 odHaze(vec3 d) {
  vec3 hd = normalize(vec3(d.x, max(d.y, 0.0) * 0.45 + 0.012, d.z));
  return odSkyBase(hd, 0.0) - odSunGlow(dot(hd, OD_SUN), 0.25, 0.0);
}
#endif`;

export const FOG_FN_GLSL = /* glsl */ `
#ifndef OD_FOG_DEFINED
#define OD_FOG_DEFINED 1
vec3 odApplyFog(vec3 col, vec3 offs, float density) {
  float fDist = length(offs);
  vec3 fDir = offs / max(fDist, 1e-4);
  const float fH = 180.0;
  float fDy = offs.y / fH;
  float fK = abs(fDy) > 1e-3 ? (1.0 - exp(-fDy)) / fDy : 1.0;
  float fOd = density * exp(-max(cameraPosition.y, 0.0) / fH) * max(fDist - 180.0, 0.0) * fK;
  return mix(col, odHaze(fDir), 1.0 - exp(-fOd));
}
#endif`;

export const SKY_FULL_GLSL = /* glsl */ `
${SKY_BASE_GLSL}
#ifndef OD_SKY_FULL_DEFINED
#define OD_SKY_FULL_DEFINED 1
#ifndef OD_CORE
#define OD_CORE 1.0
#endif
float odHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float odNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(odHash(i), odHash(i + vec2(1, 0)), u.x),
             mix(odHash(i + vec2(0, 1)), odHash(i + vec2(1, 1)), u.x), u.y);
}
float odFbm(vec2 p) {
  float a = 0.5, s = 0.0;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < ${QUALITY.cloudOctaves}; i++) { s += a * odNoise(p); p = r * p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
vec3 odSky(vec3 d, float mode) {
  vec3 col = odSkyBase(d, mode < 0.5 ? 0.5 : 0.3);
  if (d.y > 0.02) {
    vec2 q = d.xz / pow(max(d.y, 0.02) + 0.14, 0.6) * 1.1;
    float c = smoothstep(0.54, 0.78, odFbm(q * 0.32 + 1.4));
    float fade = smoothstep(0.02, 0.18, d.y);
    col = mix(col, vec3(0.95, 0.97, 1.0), c * fade * 0.55);
  }
  return col;
}
#endif`;

/**
 * Injects local uOdOrigin, vFogOffset, and coastal sky/fog functions directly into an
 * Ocean Drive material shader without mutating global THREE.ShaderChunk.
 */
export function injectOdShader(shader, { fullSky = false, fogFn = false } = {}) {
  shader.uniforms.uOdOrigin = OD_ORIGIN_UNIFORM;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform vec2 uOdOrigin;\nvarying vec3 vOdFogOffset;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvOdFogOffset = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;');

  const glslHead = `${fullSky ? SKY_FULL_GLSL : SKY_BASE_GLSL}${fogFn ? FOG_FN_GLSL : ''}`;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vOdFogOffset;\n${glslHead}`)
    .replaceAll('vFogOffset', 'vOdFogOffset');
}
