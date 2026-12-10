'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { Pencil, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { parseComment } from '@/lib/tasks/mentions'
import { MentionComposer } from '@/components/tasks/mention-composer'

export type CommentRow = {
  id: string
  content: string
  created_at: string
  edited_at?: string | null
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
 * Callbacks resolve to an error message, or null on success, so a failure is shown and what you typed is kept.
 * You can edit and delete your own comments; admins (`canModerate`) can also delete anyone's. Viewers can read only.
 */
export function CommentsPanel({
  comments,
  members,
  currentUserId,
  canComment = true,
  canModerate = false,
  onSubmit,
  onEdit,
  onDelete,
}: {
  comments: CommentRow[]
  members: CommentMember[]
  currentUserId: string | null
  canComment?: boolean
  canModerate?: boolean
  onSubmit: (content: string) => Promise<string | null>
  onEdit?: (commentId: string, content: string) => Promise<string | null>
  onDelete?: (commentId: string) => Promise<string | null>
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const nameById = useMemo(() => new Map(members.map((m) => [m.id, m.full_name || m.email || 'Member'])), [members])
  const ordered = useMemo(() => [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at)), [comments])

  // Stay at the newest message when one arrives.
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [ordered.length])

  async function remove(comment: CommentRow) {
    if (!onDelete || busyId) return
    if (!window.confirm('Delete this comment? This cannot be undone.')) return
    setBusyId(comment.id)
    setRowError(null)
    let failure: string | null
    try {
      failure = await onDelete(comment.id)
    } catch {
      failure = 'Could not delete the comment'
    }
    setBusyId(null)
    if (failure) setRowError({ id: comment.id, message: failure })
  }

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
            const mine = !!currentUserId && comment.user_id === currentUserId
            const settled = !comment._isPending
            const canEditThis = settled && mine && canComment && !!onEdit
            const canDeleteThis = settled && (mine || canModerate) && !!onDelete
            const editing = editingId === comment.id
            return (
              <div key={comment.id} data-comment={comment.id} className={cn('group flex gap-3', (comment._isPending || busyId === comment.id) && 'opacity-60')}>
                <div
                  aria-hidden
                  className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700"
                >
                  {name.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-bold text-slate-900">{name}</span>
                    <span className="text-xs font-semibold text-slate-400">
                      {comment._isPending ? 'Sending…' : formatDistanceToNow(new Date(comment.created_at), { addSuffix: true })}
                    </span>
                    {comment.edited_at && <span className="text-xs text-slate-400" title={new Date(comment.edited_at).toLocaleString()}>(edited)</span>}
                    {!editing && (canEditThis || canDeleteThis) && (
                      <span className="ml-auto flex gap-1 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                        {canEditThis && (
                          <button
                            type="button"
                            aria-label="Edit comment"
                            onClick={() => {
                              setRowError(null)
                              setEditingId(comment.id)
                            }}
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDeleteThis && (
                          <button
                            type="button"
                            aria-label="Delete comment"
                            onClick={() => void remove(comment)}
                            disabled={busyId === comment.id}
                            className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </span>
                    )}
                  </div>

                  {editing && onEdit ? (
                    <MentionComposer
                      members={members}
                      initialContent={comment.content}
                      ariaLabel="Edit comment text"
                      submitLabel="Save"
                      autoFocus
                      hint="Ctrl/⌘ + Enter to save · Esc to cancel"
                      onCancel={() => setEditingId(null)}
                      onSubmit={async (content) => {
                        const failure = await onEdit(comment.id, content)
                        if (!failure) setEditingId(null)
                        return failure
                      }}
                    />
                  ) : (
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
                  )}
                  {rowError?.id === comment.id && (
                    <p role="alert" className="mt-1 text-xs font-medium text-red-600">
                      {rowError.message}
                    </p>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {canComment ? (
        <MentionComposer members={members} onSubmit={onSubmit} />
      ) : (
        <p className="shrink-0 rounded-xl bg-slate-50 px-3 py-2 text-center text-xs font-medium text-slate-500">
          You have read-only access, so you can read comments but not post them.
        </p>
      )}
    </div>
  )
}
