import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// The dev and preview servers stay on this computer only (localhost), never on the network.
// A --host flag on the command line would override the settings below, so it is refused outright.
const argv = (globalThis as unknown as { process: { argv: string[] } }).process.argv;
if (argv.some((a) => a === '--host' || a.startsWith('--host='))) {
  throw new Error('Unphased Selects keeps its dev server on localhost only. Run it without --host.');
}

export default defineConfig({
  server: { host: 'localhost' },
  preview: { host: 'localhost' },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt', // a new version waits for 'Update now' (see Layout), so old code never keeps running unnoticed
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Unphased Selects',
        short_name: 'Selects',
        description: 'A quiet photo sorting assistant for photographers.',
        theme_color: '#f6f5f2',
        background_color: '#f6f5f2',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
