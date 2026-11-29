import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// The reading-time check runs the real timer hook on a small stand-in for React, so that every
// timer and every render happens at a time the check chooses. See .agents/skills/verify-reading-time.
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      '@main': resolve('src/main'),
      '@': resolve('src/renderer/src'),
      react: resolve('tests/formal/reading-time/fake-react.ts'),
    },
  },
  test: { include: ['tests/formal/reading-time/*.check.ts'], testTimeout: 120_000 },
})
