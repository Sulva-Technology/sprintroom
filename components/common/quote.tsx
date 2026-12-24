import { localDateKey } from '@/lib/rhythm-nudge'
import { QUOTE_SOURCE, quoteFor, type QuoteMoment } from '@/lib/quotes'
import { cn } from '@/lib/utils'

/** One line from the book. Server pages pass `dateKey`, the user's own day. */
export function Quote({ moment, dateKey, className }: { moment: QuoteMoment; dateKey?: string; className?: string }) {
  return (
    <figure className={cn('text-sm text-muted-foreground', className)}>
      <blockquote className="inline italic">&ldquo;{quoteFor(moment, dateKey ?? localDateKey(new Date()))}&rdquo;</blockquote>{' '}
      <figcaption className="inline whitespace-nowrap text-xs">{QUOTE_SOURCE}</figcaption>
    </figure>
  )
}
