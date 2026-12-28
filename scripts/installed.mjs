import { homedir } from 'node:os'
import { join } from 'node:path'

// Where the installed app keeps the user's library: Electron's default `userData` folder.
export const installed = join(
  process.platform === 'win32'
    ? process.env.APPDATA
    : join(homedir(), 'Library/Application Support'),
  'dogear',
)
