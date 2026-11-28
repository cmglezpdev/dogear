import { afterEach, expect, test, vi } from 'vitest'
import { LibraryDatabase } from '../../src/main/database'
import { ProgressWriter } from '../../src/main/progress'
import { BookIdSchema } from '../../src/shared/contracts'
const id = BookIdSchema.parse('a'.repeat(64))
afterEach(() => vi.useRealTimers())
test('progress writes debounce to the latest location and flush before quitting', () => {
  vi.useFakeTimers()
  const db = new LibraryDatabase(':memory:')
  try {
    db.insert({
      id,
      format: 'pdf',
      title: 'Book',
      author: null,
      file_name: 'book.pdf',
      added_at: new Date().toISOString(),
      last_opened_at: null,
      locator: null,
      progress: 0,
      total_pages: 10,
    })
    const writer = new ProgressWriter(db)
    writer.schedule({ id, locator: { kind: 'pdf', page: 2 }, progress: 0.1 })
    writer.schedule({ id, locator: { kind: 'pdf', page: 5 }, progress: 0.4 })
    expect(db.require(id).locator).toBeNull()
    vi.advanceTimersByTime(250)
    expect(db.require(id).locator).toEqual({ kind: 'pdf', page: 5 })
    writer.schedule({ id, locator: { kind: 'pdf', page: 7 }, progress: 0.6 })
    writer.flush()
    expect(db.require(id)).toMatchObject({ locator: { kind: 'pdf', page: 7 }, progress: 0.6 })
  } finally {
    db.close()
  }
})
