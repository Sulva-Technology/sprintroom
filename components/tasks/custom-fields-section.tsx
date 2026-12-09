'use client'

import { useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { createCustomField, deleteCustomField, setCustomValue } from '@/app/actions/custom-fields'
import { runMutation } from '@/lib/tasks/mutation'
import { FIELD_TYPES, FIELD_TYPE_LABEL, formatFieldValue, parseFieldInput, validateFieldValue, type FieldDef, type FieldType } from '@/lib/tasks/custom-fields'

const selectClass = 'h-9 rounded-md border border-input bg-white px-2 text-sm disabled:opacity-60'

export function CustomFieldsSection({
  taskId,
  projectId,
  fields,
  values,
  myRole,
  onChanged,
}: {
  taskId: string
  projectId: string
  fields: FieldDef[]
  values: Record<string, unknown>
  myRole: string | null
  onChanged: () => void
}) {
  const canEdit = myRole === 'owner' || myRole === 'admin' || myRole === 'member'
  const isAdmin = myRole === 'owner' || myRole === 'admin'
  const [busy, setBusy] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  // Text-like inputs keep a local draft and save on blur; the draft is dropped once the saved value comes back.
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<FieldType>('text')
  const [newOptions, setNewOptions] = useState('')

  if (fields.length === 0 && !isAdmin) return null

  const setError = (id: string, message: string | null) =>
    setErrors((prev) => {
      const next = { ...prev }
      if (message) next[id] = message
      else delete next[id]
      return next
    })

  async function save(field: FieldDef, value: unknown) {
    if (value !== null) {
      const checked = validateFieldValue(field, value)
      if (!checked.ok) return setError(field.id, checked.error)
    }
    setError(field.id, null)
    setBusy(field.id)
    const failure = await runMutation(() => setCustomValue(projectId, taskId, field.id, value), `Could not save ${field.name}`)
    setBusy(null)
    if (failure) {
      toast.error(failure)
      return
    }
    setDrafts((d) => {
      const next = { ...d }
      delete next[field.id]
      return next
    })
    onChanged()
  }

  function commitText(field: FieldDef) {
    const draft = drafts[field.id]
    if (draft === undefined) return
    const stored = values[field.id]
    const parsed = parseFieldInput(field.field_type, draft)
    // Unchanged (including "cleared something that was never set") is not a save.
    if ((parsed === null && stored === undefined) || parsed === stored) {
      setDrafts((d) => {
        const next = { ...d }
        delete next[field.id]
        return next
      })
      return
    }
    void save(field, parsed)
  }

  async function addField() {
    if (busy) return
    setBusy('new')
    const failure = await runMutation(() => createCustomField(projectId, newName, newType, newOptions), 'Could not create the field')
    setBusy(null)
    if (failure) return void toast.error(failure)
    setNewName('')
    setNewOptions('')
    setNewType('text')
    setAdding(false)
    onChanged()
  }

  async function removeField(field: FieldDef) {
    if (!window.confirm(`Delete the field "${field.name}"? Its value is removed from every task.`)) return
    setBusy(field.id)
    const failure = await runMutation(() => deleteCustomField(projectId, field.id), 'Could not delete the field')
    setBusy(null)
    if (failure) return void toast.error(failure)
    onChanged()
  }

  function control(field: FieldDef) {
    const stored = values[field.id]
    const disabled = !canEdit || busy === field.id
    const label = field.name
    switch (field.field_type) {
      case 'checkbox':
        return (
          <Checkbox checked={stored === true} disabled={disabled} aria-label={label} onCheckedChange={(checked) => void save(field, checked === true)} />
        )
      case 'dropdown':
        return (
          <select
            aria-label={label}
            className={selectClass}
            disabled={disabled}
            value={typeof stored === 'string' ? stored : ''}
            onChange={(e) => void save(field, e.target.value === '' ? null : e.target.value)}
          >
            <option value="">—</option>
            {field.options.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        )
      case 'date':
        return (
          <Input
            type="date"
            aria-label={label}
            className="h-9 w-44 bg-white"
            disabled={disabled}
            value={drafts[field.id] ?? (typeof stored === 'string' ? stored : '')}
            onChange={(e) => setDrafts((d) => ({ ...d, [field.id]: e.target.value }))}
            onBlur={() => commitText(field)}
          />
        )
      default:
        return (
          <Input
            aria-label={label}
            inputMode={field.field_type === 'number' ? 'decimal' : undefined}
            className="h-9 w-56 bg-white"
            disabled={disabled}
            maxLength={500}
            value={drafts[field.id] ?? (stored === undefined || stored === null ? '' : formatFieldValue(field, stored))}
            onChange={(e) => {
              setDrafts((d) => ({ ...d, [field.id]: e.target.value }))
              setError(field.id, null)
            }}
            onBlur={() => commitText(field)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            }}
          />
        )
    }
  }

  return (
    <section aria-label="Custom fields" className="mb-6 rounded-3xl border border-slate-100 bg-slate-50/50 p-6">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold text-slate-800">Custom fields</h3>
        {isAdmin && !adding && (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
            <Plus className="h-3.5 w-3.5" /> Add field
          </button>
        )}
      </div>

      {fields.length === 0 && <p className="mb-3 text-sm text-slate-500">No custom fields yet. Add one to track things like customer, budget or stage on every task.</p>}

      <ul className="space-y-3">
        {fields.map((field) => (
          <li key={field.id}>
            <div className="flex items-center gap-3">
              <span className="w-32 shrink-0 truncate text-sm font-medium text-slate-600" title={`${field.name} (${FIELD_TYPE_LABEL[field.field_type]})`}>{field.name}</span>
              {control(field)}
              {busy === field.id && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
              {isAdmin && (
                <button type="button" onClick={() => void removeField(field)} aria-label={`Delete field ${field.name}`} className="ml-auto text-slate-300 hover:text-red-500">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            {errors[field.id] && <p role="alert" className="mt-1 pl-[8.75rem] text-xs font-medium text-red-600">{errors[field.id]}</p>}
          </li>
        ))}
      </ul>

      {isAdmin && adding && (
        <form
          aria-label="New custom field"
          onSubmit={(e) => {
            e.preventDefault()
            void addField()
          }}
          className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-white p-3"
        >
          <div className="flex flex-wrap gap-2">
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Field name" aria-label="Field name" maxLength={60} className="h-9 min-w-40 flex-1" />
            <select aria-label="Field type" className={selectClass} value={newType} onChange={(e) => setNewType(e.target.value as FieldType)}>
              {FIELD_TYPES.map((t) => (
                <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}</option>
              ))}
            </select>
          </div>
          {newType === 'dropdown' && <Input value={newOptions} onChange={(e) => setNewOptions(e.target.value)} placeholder="Options, separated by commas" aria-label="Dropdown options" className="h-9" />}
          <div className="flex gap-2">
            <button type="submit" disabled={!newName.trim() || busy === 'new'} className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">
              {busy === 'new' && <Loader2 className="h-4 w-4 animate-spin" />} Create field
            </button>
            <button type="button" onClick={() => setAdding(false)} className="h-8 rounded-md px-3 text-sm font-semibold text-slate-500 hover:text-slate-800">Cancel</button>
          </div>
        </form>
      )}
    </section>
  )
}
