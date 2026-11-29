import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { coverUrl, type Book } from '@shared/contracts'
import { Badge } from '@/components/ui/badge'

export function BookCover({ book }: { book: Book }) {
  const [failed, setFailed] = useState(false)

  return (
    <div className={`book-cover ${book.format}`}>
      {book.cover === 'ready' && !failed ? (
        <img src={coverUrl(book.id)} alt="" onError={() => setFailed(true)} />
      ) : (
        <>
          <Badge
            variant="outline"
            className="w-fit border-current/20 text-[10px] tracking-[2px] text-inherit"
          >
            {book.format.toUpperCase()}
          </Badge>
          <BookOpen className="size-[42px]" strokeWidth={1} />
          <strong>{book.title}</strong>
        </>
      )}
    </div>
  )
}
