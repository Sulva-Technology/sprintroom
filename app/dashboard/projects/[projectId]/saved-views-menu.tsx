'use client'

import { useMemo, useState, useTransition } from 'react'
import { Bookmark, Check, Trash2, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { createSavedView, deleteSavedView, updateSavedView, type SavedViewRow } from '@/app/actions/saved-views'
import { runMutation } from '@/lib/tasks/mutation'
import { configsEqual, sanitizeViewConfig, sortViews, validateViewName, type ViewConfig } from '@/lib/tasks/saved-views'

const SELECT = 'h-9 max-w-[14rem] rounded-lg border border-border bg-white px-2 text-sm'

/**
 * Pick, save, update and delete named views. The page's own state (layout, filters, subtasks) is the source of
 * truth; this component only reads it (`current`) and asks the board to apply a stored one (`onApply`).
 * Saves show instantly through a local overlay; the server refresh then confirms them.
 */
export function SavedViewsMenu({
  projectId,
  views,
  currentUserId,
  canEdit,
  current,
  activeId,
  onActiveChange,
  onApply,
}: {
  projectId: string
  views: SavedViewRow[]
  currentUserId: string
  canEdit: boolean
  current: ViewConfig
  activeId: string | null
  onActiveChange: (id: string | null) => void
  onApply: (view: SavedViewRow) => void
}) {
  const [, startTransition] = useTransition()
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [share, setShare] = useState(false)
  const [busy, setBusy] = useState(false)
  const [upserts, setUpserts] = useState<Map<string, SavedViewRow>>(new Map())
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())

  const all = useMemo(() => {
    const merged = new Map<string, SavedViewRow>()
    for (const v of views) if (!removed.has(v.id)) merged.set(v.id, v)
    for (const [id, v] of upserts) if (!removed.has(id)) merged.set(id, v)
    return sortViews(Array.from(merged.values()), currentUserId)
  }, [views, upserts, removed, currentUserId])

  const active = all.find((v) => v.id === activeId) ?? null
  const mine = active?.created_by === currentUserId
  const dirty = active ? !configsEqual(current, sanitizeViewConfig(active.config)) : false
  const myViews = all.filter((v) => v.created_by === currentUserId)

  function run(call: () => Promise<unknown>, fallback: string, done: (row: SavedViewRow | null) => void) {
    setBusy(true)
    startTransition(async () => {
      let row: SavedViewRow | null = null
      const failure = await runMutation(async () => {
        const res = (await call()) as { success: boolean; view?: SavedViewRow; error?: { message: string } }
        if (res.success) row = res.view ?? null
        return res
      }, fallback)
      setBusy(false)
      if (failure) {
        toast.error(failure)
        return
      }
      done(row)
    })
  }

  function save() {
    const checked = validateViewName(name, myViews)
    if (!checked.ok) {
      toast.error(checked.error)
      return
    }
    run(() => createSavedView(projectId, checked.name, current, canEdit && share), 'Could not save the view', (row) => {
      if (row) {
        setUpserts((m) => new Map(m).set(row.id, row))
        onActiveChange(row.id)
      }
      setSaving(false)
      setName('')
      setShare(false)
      toast.success(`Saved view “${checked.name}”`)
    })
  }

  function updateActive() {
    if (!active) return
    run(() => updateSavedView(projectId, active.id, { config: current }), 'Could not update the view', (row) => {
      if (row) setUpserts((m) => new Map(m).set(row.id, row))
      toast.success(`Updated “${active.name}”`)
    })
  }

  function toggleShare() {
    if (!active) return
    run(() => updateSavedView(projectId, active.id, { shared: !active.shared }), 'Could not change sharing', (row) => {
      if (row) setUpserts((m) => new Map(m).set(row.id, row))
      toast.success(active.shared ? 'View is now private' : 'View shared with your team')
    })
  }

  function remove() {
    if (!active) return
    if (!window.confirm(`Delete the view “${active.name}”?`)) return
    const id = active.id
    run(() => deleteSavedView(projectId, id), 'Could not delete the view', () => {
      setRemoved((s) => new Set(s).add(id))
      onActiveChange(null)
      toast.success('View deleted')
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Saved views">
      <Bookmark className="h-4 w-4 text-slate-400" aria-hidden />
      <select
        aria-label="Saved views"
        value={active?.id ?? ''}
        onChange={(e) => {
          const next = all.find((v) => v.id === e.target.value)
          if (next) {
            onActiveChange(next.id)
            onApply(next)
          } else {
            onActiveChange(null)
          }
        }}
        className={SELECT}
      >
        <option value="">{all.length === 0 ? 'No saved views' : 'Saved views…'}</option>
        {all.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
            {v.shared ? (v.created_by === currentUserId ? ' · shared' : ' · team') : ''}
          </option>
        ))}
      </select>

      {active && dirty && (
        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700" role="status">
          Unsaved changes
        </span>
      )}
      {active && dirty && mine && (
        <Button type="button" variant="outline" size="sm" className="h-9" onClick={updateActive} disabled={busy}>
          Update view
        </Button>
      )}
      {active && mine && (
        <>
          {canEdit && (
            <Button type="button" variant="ghost" size="sm" className="h-9" onClick={toggleShare} disabled={busy} aria-pressed={active.shared}>
              <Users className="mr-1.5 h-4 w-4" />
              {active.shared ? 'Shared' : 'Share'}
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" className="h-9 text-red-600" onClick={remove} disabled={busy} aria-label={`Delete view ${active.name}`}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </>
      )}

      {!saving ? (
        <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => setSaving(true)}>
          Save view
        </Button>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <input
            autoFocus
            aria-label="View name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            placeholder="Name this view"
            className="h-9 w-44 rounded-lg border border-border bg-white px-2 text-sm"
          />
          {canEdit && (
            <label className="flex h-9 items-center gap-1.5 text-sm">
              <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
              Share with team
            </label>
          )}
          <Button type="submit" size="sm" className="h-9" disabled={busy}>
            <Check className="mr-1 h-4 w-4" />
            Save
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9"
            onClick={() => {
              setSaving(false)
              setName('')
            }}
            aria-label="Cancel saving view"
          >
            <X className="h-4 w-4" />
          </Button>
        </form>
      )}
    </div>
  )
}
