'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import {
  MAX_COMMENT_LENGTH,
  activeMentionQuery,
  buildHandles,
  encodeMentions,
  filterMembers,
  insertHandle,
  parseComment,
  validateComment,
  type MentionPick,
} from '@/lib/tasks/mentions'

export type CommentRow = {
  id: string
  content: string
  created_at: string
  user_id?: string | null
  author?: { full_name?: string | null; email?: string | null } | null
  _isPending?: boolean
}

export type CommentMember = { id: string; full_name?: string | null; email?: string | null }

const authorName = (c: CommentRow, nameById: Map<string, string>) =>
  c.author?.full_name || c.author?.email || (c.user_id ? nameById.get(c.user_id) : null) || (c._isPending ? 'You' : 'Former member')

/**
 * The conversation on a task: messages oldest-first (newest at the bottom, next to the box you type in), real author
 * names, `@mentions` rendered as chips, and a composer that offers teammates when you type "@".
 *
 * `onSubmit` receives the text to store (mentions already converted to id tokens) and resolves to an error message,
 * or null on success. The text is cleared only on success, so a failed send never loses what you wrote.
 */
export function CommentsPanel({
  comments,
  members,
  currentUserId,
  onSubmit,
}: {
  comments: CommentRow[]
  members: CommentMember[]
  currentUserId: string | null
  onSubmit: (content: string) => Promise<string | null>
}) {
  const [text, setText] = useState('')
  const [picks, setPicks] = useState<MentionPick[]>([])
  const [caret, setCaret] = useState(0)
  const [highlight, setHighlight] = useState(0)
  const [pickerDismissedAt, setPickerDismissedAt] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const handles = useMemo(() => buildHandles(members), [members])
  const nameById = useMemo(() => new Map(members.map((m) => [m.id, m.full_name || m.email || 'Member'])), [members])
  const ordered = useMemo(() => [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at)), [comments])

  // Stay at the newest message when one arrives.
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [ordered.length])

  const query = activeMentionQuery(text, caret)
  const options = query && pickerDismissedAt !== query.start ? filterMembers(members, query.query) : []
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
    const stored = encodeMentions(text, picks)
    const checked = validateComment(stored)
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
    setText('')
    setPicks([])
    setCaret(0)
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
        setPickerDismissedAt(query?.start ?? null)
        return
      }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void send()
    }
  }

  const remaining = MAX_COMMENT_LENGTH - text.length

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={listRef} className="mb-4 flex-1 space-y-4 overflow-y-auto pr-2" aria-live="polite">
        {ordered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-8 text-center">
            <p className="text-sm font-medium text-slate-500">No comments yet. Start the conversation.</p>
          </div>
        ) : (
          ordered.map((comment) => {
            const name = authorName(comment, nameById)
            return (
              <div key={comment.id} className={cn('flex gap-3', comment._isPending && 'opacity-60')}>
                <div
                  aria-hidden
                  className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700"
                >
                  {name.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="mb-1 flex items-baseline gap-2">
                    <span className="text-sm font-bold text-slate-900">{name}</span>
                    <span className="text-xs font-semibold text-slate-400">
                      {comment._isPending ? 'Sending…' : formatDistanceToNow(new Date(comment.created_at), { addSuffix: true })}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap break-words rounded-2xl rounded-tl-none border border-slate-100 bg-slate-50 p-3 text-sm text-slate-700">
                    {parseComment(comment.content).map((seg, i) =>
                      seg.type === 'text' ? (
                        <span key={i}>{seg.text}</span>
                      ) : (
                        <span
                          key={i}
                          data-mention={seg.userId}
                          className={cn(
                            'rounded px-1 font-semibold',
                            seg.userId === currentUserId ? 'bg-amber-100 text-amber-800' : 'bg-indigo-50 text-indigo-700',
                          )}
                        >
                          @{nameById.get(seg.userId) ?? seg.label}
                        </span>
                      ),
                    )}
                  </p>
                </div>
              </div>
            )
          })
        )}
      </div>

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
                  {(m.full_name || m.email || 'M').slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">{m.full_name || m.email || 'Member'}</span>
                {m.full_name && m.email && <span className="truncate text-xs text-slate-400">{m.email}</span>}
              </li>
            ))}
          </ul>
        )}

        <div className="flex gap-2">
          <Textarea
            ref={inputRef}
            aria-label="Comment"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-activedescendant={open ? `${listId}-${active}` : undefined}
            placeholder="Write a comment… type @ to mention someone"
            value={text}
            disabled={sending}
            onChange={(e) => {
              setText(e.target.value)
              setCaret(e.target.selectionStart ?? e.target.value.length)
              setHighlight(0)
              setPickerDismissedAt(null)
              if (error) setError(null)
            }}
            // The caret moves without the text changing (arrow keys, a click): keep the picker in step with it.
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onKeyUp={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onClick={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onKeyDown={onKeyDown}
            className="min-h-[44px] resize-none rounded-2xl border-slate-200 py-3 shadow-sm focus-visible:ring-primary/20"
          />
          <Button type="submit" disabled={sending || !text.trim()} className="h-[44px] rounded-2xl px-6 shadow-sm">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Sending" /> : 'Send'}
          </Button>
        </div>

        <div className="mt-1 flex min-h-5 items-center justify-between px-1 text-xs">
          <span role={error ? 'alert' : undefined} className={error ? 'font-medium text-red-600' : 'text-slate-400'}>
            {error ?? 'Ctrl/⌘ + Enter to send'}
          </span>
          {remaining < 500 && <span className={remaining < 0 ? 'font-semibold text-red-600' : 'text-slate-400'}>{remaining}</span>}
        </div>
      </form>
    </div>
  )
}
