import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { ListView } from '@/app/dashboard/projects/[projectId]/views/list-view'
import { TableView } from '@/app/dashboard/projects/[projectId]/views/table-view'
import { CalendarView } from '@/app/dashboard/projects/[projectId]/views/calendar-view'
import { ViewSwitcher } from '@/app/dashboard/projects/[projectId]/views/view-switcher'

const labelsById = new Map([['l1', { id: 'l1', name: 'Bug', color: 'red' }]])

const tasks = [
  { id: 't1', title: 'Write docs', status: 'backlog', priority: 'low', deadline: '2026-12-20T12:00:00.000Z', owner_id: null, owner: null, label_ids: [] },
  { id: 't2', title: 'Fix login', status: 'doing', priority: 'urgent', deadline: '2026-12-08T12:00:00.000Z', owner_id: 'u1', owner: { full_name: 'Amy Park' }, label_ids: ['l1'] },
  { id: 't3', title: 'Ship v2', status: 'done', priority: 'high', deadline: null, owner_id: 'u2', owner: { full_name: 'Zed Lee' }, label_ids: [] },
]

function props(over: Record<string, unknown> = {}) {
  return { tasks, canEdit: true, todayKey: '2026-12-10', labelsById, onMove: vi.fn(), onOpen: vi.fn(), onReschedule: vi.fn(), ...over }
}

const titlesInOrder = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('tbody tr')).map((tr) => tr.querySelector('td')!.textContent)

describe('ListView', () => {
  it('groups tasks under status headers and hides empty statuses', () => {
    render(<ListView {...props()} />)
    expect(screen.getByRole('region', { name: 'Backlog tasks' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Doing tasks' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Done tasks' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Review tasks' })).toBeNull()
  })

  it('collapses and expands a group', () => {
    render(<ListView {...props()} />)
    const doing = screen.getByRole('region', { name: 'Doing tasks' })
    expect(within(doing).getByText('Fix login')).toBeInTheDocument()
    fireEvent.click(within(doing).getByRole('button', { name: /doing/i }))
    expect(within(doing).queryByText('Fix login')).toBeNull()
    fireEvent.click(within(doing).getByRole('button', { name: /doing/i }))
    expect(within(doing).getByText('Fix login')).toBeInTheDocument()
  })

  it('marks an overdue due date and shows a dash when there is none', () => {
    render(<ListView {...props()} />)
    expect(screen.getByText('Dec 8')).toHaveClass('text-red-600') // due before 2026-12-10, not done
    expect(screen.getByText('Dec 20')).not.toHaveClass('text-red-600')
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('routes a status change through onMove with the task and the new status', () => {
    const onMove = vi.fn()
    render(<ListView {...props({ onMove })} />)
    fireEvent.change(screen.getByLabelText('Status of Write docs'), { target: { value: 'review' } })
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), 'review')
  })

  it('shows plain text instead of an editable select for viewers', () => {
    render(<ListView {...props({ canEdit: false })} />)
    expect(screen.queryByLabelText('Status of Write docs')).toBeNull()
  })

  it('opens a task when its title is clicked', () => {
    const onOpen = vi.fn()
    render(<ListView {...props({ onOpen })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Fix login' }))
    expect(onOpen).toHaveBeenCalledWith('t2')
  })

  it('says so when filters leave nothing', () => {
    render(<ListView {...props({ tasks: [] })} />)
    expect(screen.getByText(/no tasks match/i)).toBeInTheDocument()
  })
})

describe('TableView', () => {
  it('keeps the incoming order until a column is sorted', () => {
    const { container } = render(<TableView {...props()} />)
    expect(titlesInOrder(container)).toEqual(['Write docs', 'Fix login', 'Ship v2'])
  })

  it('sorts by priority by urgency, then reverses on a second click', () => {
    const { container } = render(<TableView {...props()} />)
    const header = screen.getByRole('button', { name: /priority/i })
    fireEvent.click(header) // ascending: low → urgent
    expect(titlesInOrder(container)).toEqual(['Write docs', 'Ship v2', 'Fix login'])
    expect(screen.getByRole('columnheader', { name: /priority/i })).toHaveAttribute('aria-sort', 'ascending')
    fireEvent.click(header) // descending: urgent → low
    expect(titlesInOrder(container)).toEqual(['Fix login', 'Ship v2', 'Write docs'])
    expect(screen.getByRole('columnheader', { name: /priority/i })).toHaveAttribute('aria-sort', 'descending')
  })

  it('keeps tasks without a due date at the bottom when sorting by due date', () => {
    const { container } = render(<TableView {...props()} />)
    const header = screen.getByRole('button', { name: /due/i })
    fireEvent.click(header)
    expect(titlesInOrder(container)).toEqual(['Fix login', 'Write docs', 'Ship v2'])
    fireEvent.click(header)
    expect(titlesInOrder(container)).toEqual(['Write docs', 'Fix login', 'Ship v2'])
  })

  it('changes a status via onMove and opens a task via onOpen', () => {
    const onMove = vi.fn()
    const onOpen = vi.fn()
    render(<TableView {...props({ onMove, onOpen })} />)
    fireEvent.change(screen.getByLabelText('Status of Fix login'), { target: { value: 'blocked' } })
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 't2' }), 'blocked')
    expect(onOpen).not.toHaveBeenCalled() // the select must not also open the drawer
    fireEvent.click(screen.getByRole('button', { name: 'Ship v2' }))
    expect(onOpen).toHaveBeenCalledWith('t3')
  })
})

describe('CalendarView', () => {
  const onReschedule = vi.fn()

  it('shows the current month and puts each task on its due day', () => {
    render(<CalendarView {...props({ onReschedule })} />)
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument()
    expect(screen.getByTitle('Fix login')).toBeInTheDocument()
    expect(screen.getByTitle('Write docs')).toBeInTheDocument()
  })

  it('lists tasks without a due date separately, hiding finished ones', () => {
    render(<CalendarView {...props({ onReschedule, tasks: [...tasks, { id: 't4', title: 'Someday', status: 'backlog', priority: 'low', deadline: null, owner_id: null, owner: null, label_ids: [] }] })} />)
    expect(screen.getByText(/No due date · 1/)).toBeInTheDocument() // "Ship v2" is done → excluded; "Someday" counted
    expect(screen.getByRole('button', { name: 'Someday' })).toBeInTheDocument()
  })

  it('navigates months and returns to today', () => {
    render(<CalendarView {...props({ onReschedule })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getByRole('heading', { name: 'January 2027' })).toBeInTheDocument()
    expect(screen.queryByTitle('Fix login')).toBeNull() // a December task is not in January's grid
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeInTheDocument()
  })

  it('opens a task when its chip is clicked', () => {
    const onOpen = vi.fn()
    render(<CalendarView {...props({ onReschedule, onOpen })} />)
    fireEvent.click(screen.getByTitle('Fix login'))
    expect(onOpen).toHaveBeenCalledWith('t2')
  })

  it('phone calendar: tapping a day lists its tasks with their full names', () => {
    const onOpen = vi.fn()
    render(<CalendarView {...props({ onReschedule, onOpen })} />)
    expect(screen.getByText('Nothing due this day.')).toBeInTheDocument() // opens on today, Dec 10
    fireEvent.click(screen.getByRole('button', { name: 'Dec 8, 1 task' }))
    fireEvent.click(screen.getByText('Fix login', { selector: 'li button span' }))
    expect(onOpen).toHaveBeenCalledWith('t2')
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(screen.getByText('Nothing due this day.')).toBeInTheDocument()
  })

  it('collapses a crowded day to three chips with a "+N more" expander', () => {
    const crowded = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, title: `Crowd ${i}`, status: 'backlog', priority: 'low', deadline: '2026-12-15T12:00:00.000Z', owner_id: null, owner: null, label_ids: [] }))
    render(<CalendarView {...props({ onReschedule, tasks: crowded })} />)
    expect(screen.getAllByTitle(/Crowd/)).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: '+2 more' }))
    expect(screen.getAllByTitle(/Crowd/)).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'show less' }))
    expect(screen.getAllByTitle(/Crowd/)).toHaveLength(3)
  })
})

describe('ViewSwitcher', () => {
  it('marks the active view and reports a change', () => {
    const onChange = vi.fn()
    render(<ViewSwitcher view="list" onChange={onChange} />)
    expect(screen.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Board' })).toHaveAttribute('aria-selected', 'false')
    fireEvent.click(screen.getByRole('tab', { name: 'Calendar' }))
    expect(onChange).toHaveBeenCalledWith('calendar')
  })
})
