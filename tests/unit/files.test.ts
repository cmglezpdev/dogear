import { expect, test } from 'vitest'
import { posix, win32 } from 'node:path'
import { isInside } from '@main/files'

test('a folder is inside the library only when the path to it never leaves the library', () => {
  const windows = 'C:\\Users\\ana\\library'

  for (const folder of [
    windows,
    `${windows}\\a`,
    `${windows}\\..exports`,
    'c:\\users\\ANA\\library',
  ])
    expect(isInside(folder, windows, win32), folder).toBe(true)

  for (const folder of [
    'C:\\Users\\ana',
    'C:\\Users\\ana\\library-2',
    'D:\\Books',
    'D:\\',
    '\\\\nas\\books',
  ])
    expect(isInside(folder, windows, win32), folder).toBe(false)

  const mac = '/Users/ana/library'

  for (const folder of [mac, `${mac}/a`, `${mac}/..exports`])
    expect(isInside(folder, mac, posix), folder).toBe(true)

  for (const folder of ['/Users/ana', '/Users/ana/library-2', '/Volumes/Books'])
    expect(isInside(folder, mac, posix), folder).toBe(false)
})
