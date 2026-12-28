import { afterEach, beforeEach, expect, test } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { isInside, replaceFile } from '@main/files'

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-files-'))
})

afterEach(() => rm(directory, { recursive: true, force: true }))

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

test('a file that can never be replaced gives the first reason and stays as it was', async () => {
  const from = join(directory, 'new')
  const to = join(directory, 'folder')

  await writeFile(from, 'new')
  await mkdir(join(to, 'kept'), { recursive: true })

  await expect(replaceFile(from, to)).rejects.toHaveProperty('syscall', 'rename')
  expect(await readFile(from, 'utf8')).toBe('new')
})
