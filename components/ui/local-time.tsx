'use client'

import { useSyncExternalStore } from 'react'

const never = () => () => {}

/**
 * A moment in the reader's own time zone. The server doesn't know that zone, so
 * it leaves the text out; printing its own made React throw the page away and
 * draw it again.
 */
export function LocalTime({ value }: { value: string }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false)
  return (
    <time dateTime={value}>
      {inBrowser ? new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '\u00a0'}
    </time>
  )
}
