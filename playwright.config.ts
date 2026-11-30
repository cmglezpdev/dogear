import { defineConfig } from '@playwright/test'

// Every test launches its own app on its own data folder, so tests never share state.
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 60000,
})
