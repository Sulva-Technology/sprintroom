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


describe('editing, deleting and permissions', () => {
  const mine = (over: Partial<CommentRow> = {}) => row({ id: 'm1', content: 'my words', user_id: ME, author: { full_name: 'Me Myself' }, ...over })
  const theirs = (over: Partial<CommentRow> = {}) => row({ id: 't1', content: 'their words', user_id: ANN, author: { full_name: 'Ann Lee' }, created_at: '2026-12-10T10:00:00Z', ...over })

  function mountEditable(over: Record<string, unknown> = {}) {
    const onEdit = vi.fn().mockResolvedValue(null)
    const onDelete = vi.fn().mockResolvedValue(null)
    const onSubmit = vi.fn().mockResolvedValue(null)
    render(
      <CommentsPanel comments={[mine(), theirs()]} members={members} currentUserId={ME} onSubmit={onSubmit} onEdit={onEdit} onDelete={onDelete} {...over} />,
    )
    return { onEdit, onDelete, onSubmit }
  }
  const within1 = (id: string) => within(document.querySelector(`[data-comment="${id}"]`) as HTMLElement)

  it('offers edit and delete on my comments only', () => {
    mountEditable()
    expect(within1('m1').getByLabelText('Edit comment')).toBeInTheDocument()
    expect(within1('m1').getByLabelText('Delete comment')).toBeInTheDocument()
    expect(within1('t1').queryByLabelText('Edit comment')).not.toBeInTheDocument()
    expect(within1('t1').queryByLabelText('Delete comment')).not.toBeInTheDocument()
  })

  it('an admin (moderator) may delete someone else\'s comment but still cannot edit it', () => {
    mountEditable({ canModerate: true })
    expect(within1('t1').getByLabelText('Delete comment')).toBeInTheDocument()
    expect(within1('t1').queryByLabelText('Edit comment')).not.toBeInTheDocument()
  })

  it('a viewer sees the conversation but no composer and no edit/delete, with an explanation', () => {
    mountEditable({ canComment: false })
    expect(screen.queryByLabelText('Comment')).not.toBeInTheDocument()
    expect(screen.getByText(/read-only access/)).toBeInTheDocument()
    expect(within1('m1').queryByLabelText('Edit comment')).not.toBeInTheDocument()
  })

  it('no actions on a comment that is still being sent', () => {
    render(<CommentsPanel comments={[mine({ _isPending: true })]} members={members} currentUserId={ME} onSubmit={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.queryByLabelText('Edit comment')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Delete comment')).not.toBeInTheDocument()
  })

  it('shows an (edited) marker only on edited comments', () => {
    render(<CommentsPanel comments={[mine({ edited_at: '2026-12-10T11:00:00Z' }), theirs()]} members={members} currentUserId={ME} onSubmit={vi.fn()} />)
    expect(screen.getAllByText('(edited)')).toHaveLength(1)
  })

  it('edit: opens a box prefilled with the current words, saves, and closes', async () => {
    const { onEdit } = mountEditable()
    fireEvent.click(within1('m1').getByLabelText('Edit comment'))
    const box = screen.getByLabelText('Edit comment text') as HTMLTextAreaElement
    expect(box.value).toBe('my words')
    fireEvent.change(box, { target: { value: 'my better words' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onEdit).toHaveBeenCalledWith('m1', 'my better words'))
    await waitFor(() => expect(screen.queryByLabelText('Edit comment text')).not.toBeInTheDocument())
  })

  it('edit: Save is disabled until something changed', () => {
    mountEditable()
    fireEvent.click(within1('m1').getByLabelText('Edit comment'))
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Edit comment text'), { target: { value: 'changed' } })
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('edit: stored mention tokens are shown as readable @Name, and a no-op edit stores the SAME text', async () => {
    const stored = `thanks @[Ann Lee](user:${ANN}) !`
    const onEdit = vi.fn().mockResolvedValue(null)
    render(<CommentsPanel comments={[mine({ content: stored })]} members={members} currentUserId={ME} onSubmit={vi.fn()} onEdit={onEdit} />)
    fireEvent.click(screen.getByLabelText('Edit comment'))
    const box = screen.getByLabelText('Edit comment text') as HTMLTextAreaElement
    expect(box.value).toBe('thanks @Ann Lee !')
    // Change an unrelated word: the mention must survive as a real mention.
    fireEvent.change(box, { target: { value: 'many thanks @Ann Lee !' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onEdit).toHaveBeenCalledWith('m1', `many thanks @[Ann Lee](user:${ANN}) !`))
  })

  it('REGRESSION: a failed edit keeps the box open with the text and shows why', async () => {
    const onEdit = vi.fn().mockResolvedValue('You can only edit your own comments')
    render(<CommentsPanel comments={[mine()]} members={members} currentUserId={ME} onSubmit={vi.fn()} onEdit={onEdit} />)
    fireEvent.click(screen.getByLabelText('Edit comment'))
    fireEvent.change(screen.getByLabelText('Edit comment text'), { target: { value: 'new' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByText('You can only edit your own comments')).toBeInTheDocument())
    expect((screen.getByLabelText('Edit comment text') as HTMLTextAreaElement).value).toBe('new')
  })

  it('Cancel and Escape abandon the edit without calling the server', () => {
    const { onEdit } = mountEditable()
    fireEvent.click(within1('m1').getByLabelText('Edit comment'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Edit comment text')).not.toBeInTheDocument()
    fireEvent.click(within1('m1').getByLabelText('Edit comment'))
    fireEvent.keyDown(screen.getByLabelText('Edit comment text'), { key: 'Escape' })
    expect(screen.queryByLabelText('Edit comment text')).not.toBeInTheDocument()
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('delete: asks first, then deletes', async () => {
    const { onDelete } = mountEditable()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(within1('m1').getByLabelText('Delete comment'))
    expect(onDelete).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    fireEvent.click(within1('m1').getByLabelText('Delete comment'))
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith('m1'))
    confirm.mockRestore()
  })

  it('REGRESSION: a refused delete is reported next to the comment (it is not silently kept or dropped)', async () => {
    const onDelete = vi.fn().mockResolvedValue('You can only delete your own comments')
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<CommentsPanel comments={[mine()]} members={members} currentUserId={ME} onSubmit={vi.fn()} onDelete={onDelete} />)
    fireEvent.click(screen.getByLabelText('Delete comment'))
    expect(await screen.findByText('You can only delete your own comments')).toBeInTheDocument()
    expect(screen.getByText('my words')).toBeInTheDocument()
  })

  it('a delete that throws is reported, not an unhandled rejection', async () => {
    const onDelete = vi.fn().mockRejectedValue(new Error('network'))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<CommentsPanel comments={[mine()]} members={members} currentUserId={ME} onSubmit={vi.fn()} onDelete={onDelete} />)
    fireEvent.click(screen.getByLabelText('Delete comment'))
    expect(await screen.findByText('Could not delete the comment')).toBeInTheDocument()
  })
})
