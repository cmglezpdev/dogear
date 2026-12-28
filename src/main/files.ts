import { rename } from 'node:fs/promises'
import nodePath from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

// `relative` answers an absolute path when the two folders are on different Windows drives.
export function isInside(folder: string, parent: string, path = nodePath): boolean {
  const route = path.relative(parent, folder)

  return !path.isAbsolute(route) && route.split(path.sep)[0] !== '..'
}

const inUse = new Set(['EPERM', 'EACCES', 'EBUSY'])
const patience = 2000

// Windows refuses to move or replace a file that another handle has open. The book protocol, an
// antivirus and the search indexer hold one only for a moment, so this tries again for a while.
export async function replaceFile(from: string, to: string): Promise<void> {
  const start = performance.now()

  for (;;)
    try {
      await rename(from, to)

      return
    } catch (error) {
      const retry =
        process.platform === 'win32' &&
        inUse.has((error as NodeJS.ErrnoException).code ?? '') &&
        performance.now() - start < patience

      if (!retry) throw error

      await wait(50)
    }
}
