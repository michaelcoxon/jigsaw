import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { icons, manifestIcons } from './icon'

export default defineConfig({
  // Relative asset links, so the build works in a subfolder such as GitHub Pages' /jigsaw/.
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    icons(),
    VitePWA({
      // A new version takes over in the background, so the next load always gets it. Asking first would
      // leave players on an old version that can't open a database another tab has upgraded.
      registerType: 'autoUpdate',
      // Only registers. The plugin's own client code would also reload the page, in the middle of a game.
      injectRegister: 'script-defer',
      workbox: {
        globPatterns: ['**/*.{html,js,css,svg,png,woff2}'],
        // The 3D code is large, so it is kept only once someone opens a 3D puzzle. Then it works offline too.
        globIgnores: ['**/lazy-*'],
        runtimeCaching: [
          { urlPattern: /\/lazy-[^/]+\.js$/, handler: 'CacheFirst', options: { cacheName: 'lazy-code', expiration: { maxEntries: 8 } } },
        ],
        cleanupOutdatedCaches: true,
        // Needed for the takeover above: the plugin only sets these itself when its own client code is used.
        skipWaiting: true,
        clientsClaim: true,
      },
      manifest: {
        name: 'Jigsaw',
        short_name: 'Jigsaw',
        description: 'Turn your own images into jigsaw puzzles.',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f7f8f8',
        theme_color: '#f7f8f8',
        icons: manifestIcons(),
      },
    }),
  ],
  // Names the code that isn't needed at the start, so that the service worker can tell it apart.
  build: { chunkSizeWarningLimit: 900, rollupOptions: { output: { chunkFileNames: 'assets/lazy-[name]-[hash].js' } } },
  // A separate cache lets the browser tests run next to an open dev server.
  cacheDir: process.env.E2E ? 'node_modules/.vite-e2e' : undefined,
})
