import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: vi.fn() } }))
const setCustomValue = vi.fn()
const createCustomField = vi.fn()
const deleteCustomField = vi.fn()
vi.mock('@/app/actions/custom-fields', () => ({
  setCustomValue: (...a: unknown[]) => setCustomValue(...a),
  createCustomField: (...a: unknown[]) => createCustomField(...a),
  deleteCustomField: (...a: unknown[]) => deleteCustomField(...a),
}))

import { CustomFieldsSection } from '@/components/tasks/custom-fields-section'
import type { FieldDef } from '@/lib/tasks/custom-fields'

const fields: FieldDef[] = [
  { id: 'f-text', name: 'Customer', field_type: 'text', options: [] },
  { id: 'f-num', name: 'Budget', field_type: 'number', options: [] },
  { id: 'f-dd', name: 'Stage', field_type: 'dropdown', options: ['Lead', 'Won'] },
  { id: 'f-cb', name: 'Approved', field_type: 'checkbox', options: [] },
  { id: 'f-date', name: 'Review by', field_type: 'date', options: [] },
]

function mount(over: Record<string, unknown> = {}) {
  const onChanged = vi.fn()
  render(<CustomFieldsSection taskId="t1" projectId="p1" fields={fields} values={{}} myRole="member" onChanged={onChanged} {...over} />)
  return { onChanged }
}
const blurWith = (label: string, value: string) => {
  const el = screen.getByLabelText(label)
  fireEvent.change(el, { target: { value } })
  fireEvent.blur(el)
}

beforeEach(() => {
  for (const f of [toastError, setCustomValue, createCustomField, deleteCustomField]) f.mockReset()
  for (const f of [setCustomValue, createCustomField, deleteCustomField]) f.mockResolvedValue({ success: true })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('setting values', () => {
  it('text saves on blur, trimmed', async () => {
    const { onChanged } = mount()
    blurWith('Customer', '  Acme  ')
    await waitFor(() => expect(setCustomValue).toHaveBeenCalledWith('p1', 't1', 'f-text', 'Acme'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('number saves as a number, and 0 is a value (not "empty")', async () => {
    mount()
    blurWith('Budget', '12.5')
    await waitFor(() => expect(setCustomValue).toHaveBeenCalledWith('p1', 't1', 'f-num', 12.5))
    setCustomValue.mockClear()
    blurWith('Budget', '0')
    await waitFor(() => expect(setCustomValue).toHaveBeenCalledWith('p1', 't1', 'f-num', 0))
  })

  it('an invalid number shows an inline error and never reaches the server', () => {
    mount()
    blurWith('Budget', '12abc')
    expect(screen.getByRole('alert')).toHaveTextContent('Value must be a number')
    expect(setCustomValue).not.toHaveBeenCalled()
  })

  it('dropdown saves the option, and "—" clears (null)', async () => {
    mount({ values: { 'f-dd': 'Lead' } })
    fireEvent.change(screen.getByLabelText('Stage'), { target: { value: 'Won' } })
    await waitFor(() => expect(setCustomValue).toHaveBeenCalledWith('p1', 't1', 'f-dd', 'Won'))
    fireEvent.change(screen.getByLabelText('Stage'), { target: { value: '' } })
    await waitFor(() => expect(setCustomValue).toHaveBeenLastCalledWith('p1', 't1', 'f-dd', null))
  })

  it('checkbox saves true and false', async () => {
    mount({ values: { 'f-cb': true } })
    fireEvent.click(screen.getByLabelText('Approved'))
    await waitFor(() => expect(setCustomValue).toHaveBeenCalledWith('p1', 't1', 'f-cb', false))
  })

  it('date saves a date, and clearing it sends null', async () => {
    mount({ values: { 'f-date': '2026-12-24' } })
    blurWith('Review by', '2027-01-05')
    await waitFor(() => expect(setCustomValue).toHaveBeenCalledWith('p1', 't1', 'f-date', '2027-01-05'))
    setCustomValue.mockClear()
    blurWith('Review by', '')
    await waitFor(() => expect(setCustomValue).toHaveBeenCalledWith('p1', 't1', 'f-date', null))
    // Impossible dates (Feb 30) cannot be produced by a date input - the browser sanitises them to "" - and
    // the calendar-date rule itself is covered by custom-fields-lib.test.ts and the SQL suite.
  })

  it('clearing a set text value sends null; blurring an untouched or never-set field sends nothing', async () => {
    mount({ values: { 'f-text': 'Acme' } })
    blurWith('Customer', '   ')
    await waitFor(() => expect(setCustomValue).toHaveBeenCalledWith('p1', 't1', 'f-text', null))
    setCustomValue.mockClear()
    blurWith('Budget', '') // never set, still empty
    blurWith('Customer', 'Acme') // unchanged vs stored
    expect(setCustomValue).not.toHaveBeenCalled()
  })

  it('shows stored values', () => {
    mount({ values: { 'f-text': 'Acme', 'f-num': 7, 'f-dd': 'Won', 'f-cb': true, 'f-date': '2026-12-24' } })
    expect(screen.getByLabelText('Customer')).toHaveValue('Acme')
    expect(screen.getByLabelText('Budget')).toHaveValue('7')
    expect(screen.getByLabelText('Stage')).toHaveValue('Won')
    expect(screen.getByLabelText('Review by')).toHaveValue('2026-12-24')
  })

  it('a returned failure toasts and a thrown action does not crash', async () => {
    setCustomValue.mockResolvedValueOnce({ success: false, error: { message: 'You do not have permission to change this' } })
    mount()
    blurWith('Customer', 'x')
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('You do not have permission to change this'))
    setCustomValue.mockRejectedValueOnce(new Error('network down'))
    blurWith('Customer', 'y')
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not save Customer'))
  })
})

describe('roles (UX only; RLS is the real gate)', () => {
  it('a viewer sees values but every control is disabled and there is no admin UI', () => {
    mount({ myRole: 'viewer', values: { 'f-text': 'Acme' } })
    for (const label of ['Customer', 'Budget', 'Stage', 'Review by']) expect(screen.getByLabelText(label)).toBeDisabled()
    // The checkbox is a <span role="checkbox">, which reports disabled via aria-disabled rather than the attribute.
    expect(screen.getByLabelText('Approved')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByText('Add field')).toBeNull()
    expect(screen.queryByLabelText(/Delete field/)).toBeNull()
  })

  it('a member can set values but cannot add or delete fields', () => {
    mount({ myRole: 'member' })
    expect(screen.getByLabelText('Customer')).toBeEnabled()
    expect(screen.queryByText('Add field')).toBeNull()
    expect(screen.queryByLabelText(/Delete field/)).toBeNull()
  })

  it('renders nothing for a non-admin when the workspace has no fields', () => {
    const { container } = render(<CustomFieldsSection taskId="t1" projectId="p1" fields={[]} values={{}} myRole="member" onChanged={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('an admin with no fields sees the empty state and can add one', () => {
    render(<CustomFieldsSection taskId="t1" projectId="p1" fields={[]} values={{}} myRole="admin" onChanged={() => {}} />)
    expect(screen.getByText(/No custom fields yet/)).toBeInTheDocument()
    expect(screen.getByText('Add field')).toBeInTheDocument()
  })
})

describe('admin: manage fields', () => {
  it('creates a dropdown field with its options', async () => {
    const { onChanged } = mount({ myRole: 'admin' })
    fireEvent.click(screen.getByText('Add field'))
    fireEvent.change(screen.getByLabelText('Field name'), { target: { value: 'Priority tier' } })
    fireEvent.change(screen.getByLabelText('Field type'), { target: { value: 'dropdown' } })
    fireEvent.change(screen.getByLabelText('Dropdown options'), { target: { value: 'Gold, Silver' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create field' }))
    await waitFor(() => expect(createCustomField).toHaveBeenCalledWith('p1', 'Priority tier', 'dropdown', 'Gold, Silver'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(screen.queryByLabelText('Field name')).toBeNull() // form closed
  })

  it('only shows the options box for dropdowns', () => {
    mount({ myRole: 'admin' })
    fireEvent.click(screen.getByText('Add field'))
    expect(screen.queryByLabelText('Dropdown options')).toBeNull()
    fireEvent.change(screen.getByLabelText('Field type'), { target: { value: 'dropdown' } })
    expect(screen.getByLabelText('Dropdown options')).toBeInTheDocument()
  })

  it('keeps the form open and toasts when creating fails', async () => {
    createCustomField.mockResolvedValue({ success: false, error: { message: 'A field with that name already exists' } })
    mount({ myRole: 'admin' })
    fireEvent.click(screen.getByText('Add field'))
    fireEvent.change(screen.getByLabelText('Field name'), { target: { value: 'Customer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create field' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('A field with that name already exists'))
    expect(screen.getByLabelText('Field name')).toHaveValue('Customer')
  })

  it('deleting asks first, and declining deletes nothing', async () => {
    mount({ myRole: 'admin' })
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(screen.getByLabelText('Delete field Customer'))
    expect(deleteCustomField).not.toHaveBeenCalled()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByLabelText('Delete field Customer'))
    await waitFor(() => expect(deleteCustomField).toHaveBeenCalledWith('p1', 'f-text'))
  })
})
