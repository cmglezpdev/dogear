import type { BookId, ReadingProgress } from '@shared/contracts'
import type { LibraryDatabase } from './database'

export class ProgressWriter {
  private pending = new Map<BookId, ReadingProgress>()
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly db: LibraryDatabase) {}

  schedule(progress: ReadingProgress): void {
    this.db.validateProgress(progress)
    this.pending.set(progress.id, progress)

    if (this.timer) clearTimeout(this.timer)

    this.timer = setTimeout(() => this.flush(), 250)
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer)

    this.timer = undefined

    for (const progress of this.pending.values()) this.db.save(progress)
    this.pending.clear()
  }
}
