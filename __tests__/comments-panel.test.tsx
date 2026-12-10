import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { CommentsPanel, type CommentMember, type CommentRow } from '@/components/tasks/comments-panel'

const ANN = '11111111-1111-4111-8111-111111111111'
const BOB = '22222222-2222-4222-8222-222222222222'
const ME = '33333333-3333-4333-8333-333333333333'

const members: CommentMember[] = [
  { id: ANN, full_name: 'Ann Lee', email: 'ann@x.io' },
  { id: BOB, full_name: 'Bob Stone', email: 'bob@x.io' },
  { id: ME, full_name: 'Me Myself', email: 'me@x.io' },
]

const row = (over: Partial<CommentRow> = {}): CommentRow => ({
  id: 'c1', content: 'hello', created_at: '2026-12-10T09:00:00Z', user_id: ANN, author: { full_name: 'Ann Lee' }, ...over,
})

function mount(over: { comments?: CommentRow[]; onSubmit?: (c: string) => Promise<string | null>; members?: CommentMember[] } = {}) {
  const onSubmit = over.onSubmit ?? vi.fn().mockResolvedValue(null)
  render(<CommentsPanel comments={over.comments ?? []} members={over.members ?? members} currentUserId={ME} onSubmit={onSubmit} />)
  return { onSubmit: onSubmit as ReturnType<typeof vi.fn> }
}

const box = () => screen.getByLabelText('Comment') as HTMLTextAreaElement
function type(value: string, caret = value.length) {
  const el = box()
  el.focus() // React only reports selection changes for the focused element, as in a real browser
  fireEvent.change(el, { target: { value } })
  el.setSelectionRange(caret, caret)
  fireEvent.keyUp(el) // what the browser fires after the caret moves; React derives onSelect from it
}

describe('reading the conversation', () => {
  it('shows real author names (not a generic "Member") and an initial', () => {
    mount({ comments: [row({ author: { full_name: 'Ann Lee' } })] })
    expect(screen.getByText('Ann Lee')).toBeInTheDocument()
    expect(screen.queryByText('Member')).not.toBeInTheDocument()
  })

  it('falls back to the e-mail, then the member list, then "Former member"', () => {
    mount({
      comments: [
        row({ id: '1', author: { email: 'only@x.io' }, created_at: '2026-12-10T09:00:00Z' }),
        row({ id: '2', author: null, user_id: BOB, created_at: '2026-12-10T09:01:00Z' }),
        row({ id: '3', author: null, user_id: 'gone', created_at: '2026-12-10T09:02:00Z' }),
      ],
    })
    expect(screen.getByText('only@x.io')).toBeInTheDocument()
    expect(screen.getByText('Bob Stone')).toBeInTheDocument()
    expect(screen.getByText('Former member')).toBeInTheDocument()
  })

  it('lists oldest first, so the newest sits next to the box', () => {
    mount({ comments: [row({ id: 'b', content: 'second', created_at: '2026-12-10T10:00:00Z' }), row({ id: 'a', content: 'first', created_at: '2026-12-10T09:00:00Z' })] })
    const text = screen.getAllByText(/^(first|second)$/).map((n) => n.textContent)
    expect(text).toEqual(['first', 'second'])
  })

  it('marks an unsent offline comment as "Sending…"', () => {
    mount({ comments: [row({ _isPending: true, author: null, user_id: ME })] })
    expect(screen.getByText('Sending…')).toBeInTheDocument()
  })

  it('renders mentions as chips with the person\'s CURRENT name, and highlights mentions of me', () => {
    mount({
      comments: [
        row({ content: `hi @[Old Name](user:${ANN}) and @[Me](user:${ME}) and @[Left](user:99999999-9999-4999-8999-999999999999)` }),
      ],
    })
    const chips = Array.from(document.querySelectorAll('[data-mention]')).map((n) => n.textContent)
    expect(chips).toEqual(['@Ann Lee', '@Me Myself', '@Left']) // renamed -> current; unknown -> stored label
    expect(document.querySelector(`[data-mention="${ME}"]`)).toHaveClass('bg-amber-100')
    expect(screen.queryByText(/user:/)).not.toBeInTheDocument()
  })
})

describe('the @ picker', () => {
  it('opens on @ and lists teammates; typing narrows them', () => {
    mount()
    type('hi @')
    const list = screen.getByRole('listbox', { name: 'Mention a teammate' })
    expect(within(list).getAllByRole('option')).toHaveLength(3)
    type('hi @bo')
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent)).toEqual([expect.stringContaining('Bob Stone')])
  })

  it('stays closed for ordinary text, e-mail addresses, and when nothing matches', () => {
    mount()
    type('just words')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    type('mail me@x')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    type('@zzzz')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('Enter picks the highlighted person; the box shows @Name (no markup) and closes the list', () => {
    mount()
    type('hi @an')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(box().value).toBe('hi @Ann Lee ')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('arrow keys move the highlight (wrapping) and Tab also picks', () => {
    mount()
    type('@')
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    expect(screen.getAllByRole('option')[2]).toHaveAttribute('aria-selected', 'true') // wrapped to the last
    fireEvent.keyDown(box(), { key: 'Tab' })
    expect(box().value).toBe('@Me Myself ')
  })

  it('clicking an option picks it', () => {
    mount()
    type('@bob')
    fireEvent.mouseDown(screen.getByRole('option'))
    expect(box().value).toBe('@Bob Stone ')
  })

  it('Escape closes the list without changing the text, and typing on reopens it', () => {
    mount()
    type('@an')
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(box().value).toBe('@an')
    type('@ann')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('picks the right spot when the caret is in the middle of the text', () => {
    mount()
    type('hi @an there', 6)
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(box().value).toBe('hi @Ann Lee  there')
  })

  it('while the list is closed, Enter is a normal newline (it does not submit)', () => {
    const { onSubmit } = mount()
    type('hello')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('sending', () => {
  it('converts picked mentions into id tokens and sends that', async () => {
    const { onSubmit } = mount()
    type('hi @an')
    fireEvent.keyDown(box(), { key: 'Enter' })
    type('hi @Ann Lee please look')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(`hi @[Ann Lee](user:${ANN}) please look`))
  })

  it('REGRESSION: the box is emptied after a successful send (it used to keep the text)', async () => {
    mount()
    type('first comment')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(box().value).toBe(''))
  })

  it('REGRESSION: a failed send keeps what you typed and says why (it used to fail silently)', async () => {
    const onSubmit = vi.fn().mockResolvedValue('Could not post the comment')
    mount({ onSubmit })
    type('important thought')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not post the comment')
    expect(box().value).toBe('important thought')
  })

  it('REGRESSION: a send that THROWS is reported, not an unhandled rejection', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error('network'))
    mount({ onSubmit })
    type('x')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not post the comment')
    expect(box().value).toBe('x')
  })

  it('a mention whose text was deleted before sending is not sent', async () => {
    const { onSubmit } = mount()
    type('@an')
    fireEvent.keyDown(box(), { key: 'Enter' })
    type('never mind')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('never mind'))
  })

  it('Ctrl+Enter sends', async () => {
    const { onSubmit } = mount()
    type('quick')
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('quick'))
  })

  it('cannot send blank text, and refuses text over the limit without calling the server', () => {
    const { onSubmit } = mount()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    type('x'.repeat(4001))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/limited to 4000/)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('does not send twice while a send is in flight', async () => {
    let finish: (v: string | null) => void = () => {}
    const onSubmit = vi.fn().mockReturnValue(new Promise<string | null>((r) => (finish = r)))
    mount({ onSubmit })
    type('once')
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    finish(null)
    await waitFor(() => expect(box().value).toBe(''))
  })

  it('two members with the same name get distinct handles, and the right one is sent', async () => {
    const twins: CommentMember[] = [
      { id: ANN, full_name: 'Sam Kim', email: 'sam.a@x.io' },
      { id: BOB, full_name: 'Sam Kim', email: 'sam.b@x.io' },
    ]
    const { onSubmit } = mount({ members: twins })
    type('@sam')
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(box().value).toBe('@Sam Kim sam.b ')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.stringContaining(`user:${BOB}`)))
  })
})
