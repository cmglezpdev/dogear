import { spawnSync } from 'node:child_process'
import { installed } from './installed.mjs'

// Opens the installed app's own library, not a copy. Only the user runs this.
const { status } = spawnSync('pnpm dev', {
  env: { ...process.env, DOGEAR_USER_DATA: installed },
  shell: true,
  stdio: 'inherit',
})

process.exitCode = status ?? 1
