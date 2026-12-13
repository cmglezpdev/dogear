import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { coverUrl, type Book } from '@shared/contracts'
import { Badge } from '@/components/ui/badge'

export function BookCover({ book, surface = false }: { book: Book; surface?: boolean }) {
  const [failed, setFailed] = useState(false)

  return (
    <div className={`book-cover ${book.format}`} data-surface={surface || undefined}>
      {book.cover === 'ready' && !failed ? (
        <img src={coverUrl(book.id)} alt="" onError={() => setFailed(true)} />
      ) : (
        <>
          <BookOpen className="size-[42px]" strokeWidth={1} />
          <strong>{book.title}</strong>
        </>
      )}

      <Badge
        variant="outline"
        className="absolute top-2.5 right-2.5 border-current/20 bg-inherit text-[10px] tracking-[2px] text-inherit"
      >
        {book.format.toUpperCase()}
      </Badge>
    </div>
  )
}
