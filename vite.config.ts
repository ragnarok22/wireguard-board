import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { wireguardProxy } from './server/vite-proxy.ts'
import { siteMetadata } from './server/site-metadata.ts'
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), wireguardProxy(), siteMetadata()],
  define: { __BOARD_VERSION__: JSON.stringify(version) },
  build: {
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks keep their hashes across app-only deploys.
        // Only list packages the first screen needs: a catch-all
        // node_modules group would pull lazy dependencies (qrcode.react) into
        // the initial download.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'query',
              test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
              priority: 20,
            },
            {
              name: 'zod',
              test: /[\\/]node_modules[\\/]zod[\\/]/,
              priority: 20,
            },
            {
              name: 'ui',
              test: /[\\/]node_modules[\\/](@radix-ui|radix-ui|react-remove-scroll|react-remove-scroll-bar|react-style-singleton|use-callback-ref|use-sidecar|aria-hidden|get-nonce|tslib|lucide-react|cn|class-variance-authority)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
