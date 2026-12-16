import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { execSync } from 'node:child_process'
import { VitePWA } from 'vite-plugin-pwa'

const base = process.env.BASE_PATH ?? '/'
const sha = (() => {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim()
  } catch {
    return 'dev'
  }
})()
const version = process.env.KINETRA_VERSION ?? `${new Date().toISOString().slice(0, 10)} (${sha})`

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    // Tells the installed app which version is live (see src/ui/updates.ts).
    {
      name: 'kinetra-version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      // Registered from src/ui/updates.ts, which also checks for updates whenever the app is reopened.
      injectRegister: false,
      includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Kinetra',
        short_name: 'Kinetra',
        description: 'Tap-to-log training with smart progression, activity logging and friends.',
        theme_color: '#05070d',
        background_color: '#05070d',
        display: 'standalone',
        orientation: 'portrait',
        start_url: base,
        scope: base,
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // A new version takes over as soon as it has downloaded, instead of waiting for every
        // copy of the app to close (which on iPhone may never happen).
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        importScripts: ['push-sw.js'],
        runtimeCaching: [
          // The exercise library: available offline after first use, refreshed in the background.
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/library/exercises.json'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'exercise-library' },
          },
          // Exercise photos are pinned to a commit, so they never change.
          {
            urlPattern: ({ url }) => url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('/free-exercise-db@'),
            handler: 'CacheFirst',
            options: { cacheName: 'exercise-photos', expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 365 }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  server: { host: true },
})
