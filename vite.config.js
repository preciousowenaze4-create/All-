import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { VitePWA } from 'vite-plugin-pwa';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// Dev server / build for the samples: a multi-page app rooted at samples/ (index.html lists them; each sample is a
// folder with its own index.html, served at /<name>/). Samples import the engine as the package `@vibe/engine`;
// inside this repository that resolves to ./src (a game that installs the package gets it from node_modules).
// Every samples/<name>/index.html is a page: a new sample folder needs no registration here (list it on
// samples/index.html for people). `public` (static files), `shared` (modules) and `dev` (loose dev pages) are not samples.
const NOT_SAMPLES = new Set(['public', 'shared', 'dev']);
const SAMPLES = fs.readdirSync(here('./samples'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && !NOT_SAMPLES.has(d.name) && fs.existsSync(here(`./samples/${d.name}/index.html`)))
  .map((d) => d.name).sort();
// Two build passes (npm run build runs both). The first builds the games; the second, `vite build --mode extras`, builds
// the pages that are not games: the Asset library (samples/assets/, whose 3D previews import engine and demo modules)
// the sound check page (samples/sound-check/) and the starters (samples/starter-*). Built together with the games, their imports make Rollup split the code the
// demos share into many small chunks (with three demos each loaded 7 to 11 scripts instead of 4). Built apart, each
// demo loads 2 (its own chunk and the one the two demos share); the extra pages get their own chunks next to theirs.
const isExtra = (name) => name === 'assets' || name === 'sound-check' || name.startsWith('starter-');
const input = { index: here('./samples/index.html') };
for (const s of SAMPLES) if (!isExtra(s)) input[s] = here(`./samples/${s}/index.html`);
const extraInput = {};
for (const s of SAMPLES) if (isExtra(s)) extraInput[s] = here(`./samples/${s}/index.html`);

// BASE_PATH=/web-engine/ builds for GitHub Pages (a project site under a sub-path): the engine's and the samples'
// asset URLs go through import.meta.env.BASE_URL, so nothing else changes (`npm run deploy`, tools/deploy-pages.mjs).
export default defineConfig(({ mode }) => {
  const basePath = process.env.BASE_PATH || '/';
  return {
    base: basePath,
    root: here('./samples'),
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      allowedHosts: true,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      fs: { allow: [here('.')] },
    },
    plugins: mode === 'extras' ? [] : [
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['apple-touch-icon.png', 'icon.svg', 'loading-bg.jpg'],
        manifest: {
          id: basePath,
          name: 'City Explorer',
          short_name: 'City Map',
          description: 'Daytime 3D city explorer combining Midtown NYC, Miami Beach, and Ocean Drive.',
          theme_color: '#78a9e6',
          background_color: '#b7d3f2',
          display: 'standalone',
          orientation: 'any',
          start_url: basePath,
          scope: basePath,
          icons: [
            {
              src: `${basePath}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /\/(?:nyc|miami|luts|ocean-drive)\/.*\.(?:json|ktx2|basis|png|jpg|webp|glb|wasm)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'city-world-assets',
                expiration: {
                  maxEntries: 256,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
    ],
    // the second pass adds to dist/ (and leaves the public files the first one copied)
    ...(mode === 'extras' ? { publicDir: false } : {}),
    build: mode === 'extras'
      ? { target: 'es2022', outDir: here('./dist'), emptyOutDir: false, rollupOptions: { input: extraInput } }
      : { target: 'es2022', outDir: here('./dist'), emptyOutDir: true, rollupOptions: { input } },
    resolve: {
      alias: [
        { find: /^@vibe\/engine\/(core|physics|render|anim|input|camera|audio|ui|world)$/, replacement: `${here('./src')}/$1/index.js` },
        { find: /^@vibe\/engine$/, replacement: here('./src/index.js') },
      ],
    },
  };
});
