'use client'

import { useId, useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import {
  MAX_COMMENT_LENGTH,
  activeMentionQuery,
  buildHandles,
  decodeMentions,
  encodeMentions,
  filterMembers,
  insertHandle,
  validateComment,
  type MentionMember,
  type MentionPick,
} from '@/lib/tasks/mentions'

/**
 * A comment box that offers teammates when you type "@". Shows readable `@Name` while you write and hands the caller
 * the text to store (mentions converted to id tokens).
 *
 * `onSubmit` resolves to an error message, or null on success. The text is kept on failure so nothing you wrote is
 * lost. With `initialContent` (editing) the stored tokens are shown as `@Name` and converted back on save.
 */
export function MentionComposer({
  members,
  onSubmit,
  onCancel,
  initialContent = '',
  ariaLabel = 'Comment',
  placeholder = 'Write a comment… type @ to mention someone',
  submitLabel = 'Send',
  autoFocus = false,
  hint = 'Ctrl/⌘ + Enter to send',
}: {
  members: MentionMember[]
  onSubmit: (content: string) => Promise<string | null>
  onCancel?: () => void
  initialContent?: string
  ariaLabel?: string
  placeholder?: string
  submitLabel?: string
  autoFocus?: boolean
  hint?: string
}) {
  const handles = useMemo(() => buildHandles(members), [members])
  // Decoded once, when the box is created: editing then works on readable text, whatever happens to the members later.
  const [initial] = useState(() => decodeMentions(initialContent, handles))
  const [text, setText] = useState(initial.text)
  const [picks, setPicks] = useState<MentionPick[]>(initial.picks)
  const [caret, setCaret] = useState(initial.text.length)
  const [highlight, setHighlight] = useState(0)
  const [dismissedAt, setDismissedAt] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listId = useId()

  const query = activeMentionQuery(text, caret)
  const options = query && dismissedAt !== query.start ? filterMembers(members, query.query) : []
  const open = options.length > 0
  const active = Math.min(highlight, Math.max(options.length - 1, 0))

  function choose(memberId: string) {
    if (!query) return
    const handle = handles.get(memberId) ?? 'Member'
    const next = insertHandle(text, caret, query.start, handle)
    setText(next.text)
    setCaret(next.caret)
    setPicks((p) => (p.some((x) => x.id === memberId && x.handle === handle) ? p : [...p, { id: memberId, handle }]))
    setHighlight(0)
    // Put the caret after the inserted mention once React has applied the new value.
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(next.caret, next.caret)
      }
    })
  }

  async function send() {
    if (sending) return
    const checked = validateComment(encodeMentions(text, picks))
    if (!checked.ok) {
      setError(checked.error)
      return
    }
    setSending(true)
    setError(null)
    let failure: string | null
    try {
      failure = await onSubmit(checked.content)
    } catch {
      failure = 'Could not post the comment'
    }
    setSending(false)
    if (failure) {
      setError(failure)
      return
    }
    // Success. A composer that stays on screen starts fresh; an editing one is closed by its caller (onCancel/unmount).
    if (!onCancel) {
      setText('')
      setPicks([])
      setCaret(0)
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setHighlight((active + 1) % options.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setHighlight((active - 1 + options.length) % options.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        choose(options[active].id)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setDismissedAt(query?.start ?? null)
        return
      }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void send()
      return
    }
    if (e.key === 'Escape' && onCancel) {
      e.preventDefault()
      onCancel()
    }
  }

  const syncCaret = (el: HTMLTextAreaElement) => setCaret(el.selectionStart ?? 0)
  const remaining = MAX_COMMENT_LENGTH - text.length
  const unchanged = text === initial.text && onCancel !== undefined

  return (
    <form
      className="relative shrink-0"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Mention a teammate"
          className="absolute bottom-full left-0 z-20 mb-2 max-h-56 w-72 max-w-full overflow-y-auto rounded-xl border border-border bg-white p-1 shadow-lg"
        >
          {options.map((m, i) => (
            <li
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // onMouseDown (not click) so the textarea keeps focus and the caret position.
              onMouseDown={(e) => {
                e.preventDefault()
                choose(m.id)
              }}
              onMouseEnter={() => setHighlight(i)}
              className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm', i === active && 'bg-slate-100')}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[10px] font-bold text-indigo-700">
                {(m.full_name || m.name || m.email || 'M').slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{m.full_name || m.name || m.email || 'Member'}</span>
              {(m.full_name || m.name) && m.email && <span className="truncate text-xs text-slate-400">{m.email}</span>}
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2">
        <Textarea
          ref={inputRef}
          autoFocus={autoFocus}
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          placeholder={placeholder}
          value={text}
          disabled={sending}
          onChange={(e) => {
            setText(e.target.value)
            syncCaret(e.target)
            setHighlight(0)
            setDismissedAt(null)
            if (error) setError(null)
          }}
          // The caret moves without the text changing (arrow keys, a click): keep the picker in step with it.
          onSelect={(e) => syncCaret(e.currentTarget)}
          onKeyUp={(e) => syncCaret(e.currentTarget)}
          onClick={(e) => syncCaret(e.currentTarget)}
          onKeyDown={onKeyDown}
          className="min-h-[44px] resize-none rounded-2xl border-slate-200 py-3 shadow-sm focus-visible:ring-primary/20"
        />
        <div className="flex flex-col gap-1">
          <Button type="submit" disabled={sending || !text.trim() || unchanged} className="h-[44px] rounded-2xl px-5 shadow-sm">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Sending" /> : submitLabel}
          </Button>
          {onCancel && (
            <Button type="button" variant="ghost" disabled={sending} onClick={onCancel} className="h-8 rounded-xl px-3 text-xs">
              Cancel
            </Button>
          )}
        </div>
      </div>

      <div className="mt-1 flex min-h-5 items-center justify-between px-1 text-xs">
        <span role={error ? 'alert' : undefined} className={error ? 'font-medium text-red-600' : 'text-slate-400'}>
          {error ?? hint}
        </span>
        {remaining < 500 && <span className={remaining < 0 ? 'font-semibold text-red-600' : 'text-slate-400'}>{remaining}</span>}
      </div>
    </form>
  )
}
