import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.svg', 'icon-512.svg'],
      manifest: false,
      workbox: {
        // Exclude the 2.48MB seed JSON from precache (seeded into IndexedDB once)
        globIgnores: ['**/data/cet46_zero_zh.json'],
        runtimeCaching: [
          {
            // Cache word-atlas illustrations & audio across CDN fallbacks or custom R2 bucket
            urlPattern: ({ url }) =>
              /\.(webp|png|jpe?g|mp3|ogg)$/i.test(url.pathname) &&
              (url.hostname.includes('jsdelivr.net') ||
                url.hostname.includes('r2.dev') ||
                url.hostname.includes('githubusercontent.com') ||
                url.hostname.includes('dictionaryapi.dev') ||
                url.hostname.includes('gstatic.com')),
            handler: 'CacheFirst',
            options: {
              cacheName: 'sightword-media-v1',
              expiration: {
                maxEntries: 1500,
                maxAgeSeconds: 90 * 24 * 60 * 60,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
});
