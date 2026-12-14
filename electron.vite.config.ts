import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig(({ command }) => {
  const nonce = randomBytes(24).toString('base64')
  const shared = { '@shared': resolve('src/shared') }

  return {
    // Main and preload bundle their dependencies, so the packaged app ships no node_modules.
    main: {
      resolve: { alias: { ...shared, '@main': resolve('src/main') } },
      build: { externalizeDeps: false },
    },
    preload: {
      resolve: { alias: shared },
      build: {
        externalizeDeps: false,
        rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } },
      },
    },
    renderer: {
      resolve: {
        alias: {
          ...shared,
          '@': resolve('src/renderer/src'),
          '@resources': resolve('resources'),
        },
      },
      define: { __BUILD_DATE__: JSON.stringify(new Date().toISOString()) },
      plugins: [
        react(),
        tailwind(),
        {
          name: 'development-csp',
          apply: 'serve',
          transformIndexHtml: {
            order: 'post',
            handler: (html) =>
              html
                .replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`)
                .replace(
                  "connect-src 'self'",
                  "connect-src 'self' ws://localhost:* ws://127.0.0.1:*",
                ),
          },
        },
      ],
      html: command === 'serve' ? { cspNonce: nonce } : undefined,
      build: { target: 'esnext' },
    },
  }
})
