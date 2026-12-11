import { join } from 'node:path'

// Where main keeps the library, or undefined for Electron's default folder. A development run
// (`pnpm dev`) gets its own `.dogear-dev/` in the checkout, so it can never write to, or raise
// `PRAGMA user_version` of, the installed app's library.
export function dataFolder(
  env: { DOGEAR_USER_DATA?: string },
  packaged: boolean,
  checkout: string,
): string | undefined {
  if (env.DOGEAR_USER_DATA) return env.DOGEAR_USER_DATA

  return packaged ? undefined : join(checkout, '.dogear-dev')
}
