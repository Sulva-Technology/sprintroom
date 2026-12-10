import { describe, expect, it } from 'vitest'
import {
  MAX_COMMENT_LENGTH,
  MAX_MENTIONS,
  activeMentionQuery,
  buildHandles,
  decodeMentions,
  encodeMention,
  encodeMentions,
  extractMentionIds,
  filterMembers,
  insertHandle,
  parseComment,
  sanitizeMentionName,
  stripMentions,
  validateComment,
} from '@/lib/tasks/mentions'

const ANN = '11111111-1111-4111-8111-111111111111'
const BOB = '22222222-2222-4222-8222-222222222222'
const members = [
  { id: ANN, full_name: 'Ann Lee', email: 'ann@x.io' },
  { id: BOB, full_name: 'Bob Stone', email: 'bob@x.io' },
]

describe('token round trip', () => {
  it('encodes a member as @[Name](user:id) with a lowercase id', () => {
    expect(encodeMention({ id: ANN.toUpperCase(), full_name: 'Ann Lee' })).toBe(`@[Ann Lee](user:${ANN})`)
  })

  it('sanitizes names so they cannot break the token', () => {
    expect(sanitizeMentionName('Ann [the] (Boss)\nLee')).toBe('Ann the Boss Lee')
    expect(sanitizeMentionName('   ')).toBe('Member')
    expect(sanitizeMentionName('x'.repeat(200))).toHaveLength(80)
  })

  it('falls back to e-mail, then "Member", when there is no name', () => {
    expect(encodeMention({ id: ANN, email: 'ann@x.io' })).toContain('[ann@x.io]')
    expect(encodeMention({ id: ANN })).toContain('[Member]')
  })

  it('extract and parse agree on what a mention is', () => {
    const text = `hi ${encodeMention(members[0])} and ${encodeMention(members[1])}!`
    expect(extractMentionIds(text)).toEqual([ANN, BOB])
    expect(parseComment(text)).toEqual([
      { type: 'text', text: 'hi ' },
      { type: 'mention', userId: ANN, label: 'Ann Lee' },
      { type: 'text', text: ' and ' },
      { type: 'mention', userId: BOB, label: 'Bob Stone' },
      { type: 'text', text: '!' },
    ])
  })

  it('counts a person once, whatever the letter case', () => {
    const text = `@[A](user:${ANN}) @[A again](user:${ANN.toUpperCase()})`
    expect(extractMentionIds(text)).toEqual([ANN])
  })

  it('caps how many people one comment can ping', () => {
    const many = Array.from({ length: 30 }, (_, i) => `@[P${i}](user:00000000-0000-4000-8000-${String(i).padStart(12, '0')})`).join(' ')
    expect(extractMentionIds(many)).toHaveLength(MAX_MENTIONS)
  })

  it.each([
    ['not a uuid', '@[X](user:nope)'],
    ['missing brackets', `@Ann(user:${ANN})`],
    ['empty label', `@[](user:${ANN})`],
    ['newline in label', `@[a\nb](user:${ANN})`],
    ['label too long', `@[${'x'.repeat(81)}](user:${ANN})`],
  ])('treats a malformed token (%s) as plain text', (_n, text) => {
    expect(extractMentionIds(text)).toEqual([])
    expect(parseComment(text)).toEqual([{ type: 'text', text }])
  })

  it('parseComment never emits empty text segments and handles adjacent tokens', () => {
    const t = `${encodeMention(members[0])}${encodeMention(members[1])}`
    expect(parseComment(t).map((s) => s.type)).toEqual(['mention', 'mention'])
    expect(parseComment('')).toEqual([])
  })

  it('stripMentions shows @Name for plain-text places', () => {
    expect(stripMentions(`thanks ${encodeMention(members[0])}, done`)).toBe('thanks @Ann Lee, done')
    expect(stripMentions('no mentions @ here')).toBe('no mentions @ here')
  })
})

describe('activeMentionQuery (is the caret inside an @mention being typed?)', () => {
  const q = (text: string, caret = text.length) => activeMentionQuery(text, caret)

  it('opens on a bare @ and tracks what follows', () => {
    expect(q('@')).toEqual({ start: 0, query: '' })
    expect(q('hello @an')).toEqual({ start: 6, query: 'an' })
    expect(q('hello @an more', 9)).toEqual({ start: 6, query: 'an' }) // caret mid-text
  })

  it('allows one space so a full name can be typed, but not two', () => {
    expect(q('@Ann L')).toEqual({ start: 0, query: 'Ann L' })
    expect(q('@Ann Lee x')).toBeNull()
  })

  it('does not trigger inside an e-mail address', () => {
    expect(q('write to ann@x')).toBeNull()
  })

  it.each([['a lone leading space', '@ hi'], ['a newline', '@an\nxx'], ['an existing token', '@[Ann](user:1)'], ['a second @', '@an@bo']])(
    'does not trigger for %s',
    (_n, text) => expect(q(text)).toBeNull(),
  )

  it('closes when there is no @, or the query is silly long', () => {
    expect(q('plain text')).toBeNull()
    expect(q('@' + 'x'.repeat(41))).toBeNull()
  })
})

describe('filterMembers', () => {
  const all = [
    { id: '1', full_name: 'Zoe Ann' },
    { id: '2', full_name: 'Ann Lee' },
    { id: '3', full_name: 'Joanna Park' },
    { id: '4', email: 'ann.k@x.io' },
  ]
  it('puts word-prefix matches before substring matches', () => {
    expect(filterMembers(all, 'ann').map((m) => m.id)).toEqual(['1', '2', '4', '3'])
  })
  it('matches case-insensitively and respects the limit', () => {
    expect(filterMembers(all, 'ANN', 2)).toHaveLength(2)
    expect(filterMembers(all, '', 3)).toHaveLength(3)
  })
  it('returns nothing when nothing matches', () => expect(filterMembers(all, 'zzz')).toEqual([]))
})

describe('buildHandles: unique names inside the textbox', () => {
  it('uses the plain name when it is unique', () => {
    expect(buildHandles(members).get(ANN)).toBe('Ann Lee')
  })
  it('disambiguates two members with the same name using their e-mail', () => {
    const h = buildHandles([
      { id: ANN, full_name: 'Sam Kim', email: 'sam.a@x.io' },
      { id: BOB, full_name: 'sam kim', email: 'sam.b@x.io' },
    ])
    expect(h.get(ANN)).toBe('Sam Kim sam.a')
    expect(h.get(BOB)).toBe('sam kim sam.b')
    expect(new Set([...h.values()].map((v) => v.toLowerCase())).size).toBe(2)
  })
  it('still guarantees uniqueness when even the hints collide', () => {
    const h = buildHandles([
      { id: ANN, full_name: 'Sam', email: 'x@a.io' },
      { id: BOB, full_name: 'Sam', email: 'x@b.io' },
    ])
    expect(new Set([...h.values()].map((v) => v.toLowerCase())).size).toBe(2)
  })
})

describe('insertHandle', () => {
  it('replaces @query with @handle plus a space and moves the caret after it', () => {
    expect(insertHandle('hi @an there', 6, 3, 'Ann Lee')).toEqual({ text: 'hi @Ann Lee  there', caret: 12 })
  })
})

describe('encodeMentions: composing text -> stored text', () => {
  const picks = [{ id: ANN, handle: 'Ann Lee' }, { id: BOB, handle: 'Bob' }]
  const tok = (id: string, label: string) => `@[${label}](user:${id})`

  it('converts picked mentions and leaves everything else alone', () => {
    expect(encodeMentions('hi @Ann Lee, and @Bob!', picks)).toBe(`hi ${tok(ANN, 'Ann Lee')}, and ${tok(BOB, 'Bob')}!`)
  })

  it('with nothing picked, text is untouched (typing "@Ann Lee" by hand is not a mention)', () => {
    expect(encodeMentions('hi @Ann Lee', [])).toBe('hi @Ann Lee')
  })

  it('REGRESSION: a longer name is not mangled by a shorter picked one (@Bobby is not @Bob)', () => {
    expect(encodeMentions('ping @Bobby', picks)).toBe('ping @Bobby')
  })

  it('REGRESSION: the longest handle wins (@Ann Lee, not @Ann)', () => {
    const both = [{ id: BOB, handle: 'Ann' }, { id: ANN, handle: 'Ann Lee' }]
    expect(encodeMentions('@Ann Lee ok', both)).toBe(`${tok(ANN, 'Ann Lee')} ok`)
  })

  it('does not convert inside an e-mail address', () => {
    expect(encodeMentions('mail me@Bob.com', picks)).toBe('mail me@Bob.com')
  })

  it('works at the start and end of the text and on adjacent mentions', () => {
    expect(encodeMentions('@Bob @Ann Lee', picks)).toBe(`${tok(BOB, 'Bob')} ${tok(ANN, 'Ann Lee')}`)
  })

  it('is case-insensitive about the handle but keeps the picked name in the token', () => {
    expect(encodeMentions('hi @bob', picks)).toBe(`hi ${tok(BOB, 'Bob')}`)
  })

  it('a mention whose text was deleted simply disappears (nothing stale is sent)', () => {
    expect(encodeMentions('just text', picks)).toBe('just text')
  })

  it('handles regex characters in names safely', () => {
    const odd = [{ id: ANN, handle: 'A.B+C*' }]
    expect(encodeMentions('hi @A.B+C* ok', odd)).toBe(`hi ${tok(ANN, 'A.B+C*')} ok`)
    expect(encodeMentions('hi @AxByCzz ok', odd)).toBe('hi @AxByCzz ok')
  })

  it('handles non-latin names', () => {
    const p = [{ id: ANN, handle: 'Zoë Müller' }, { id: BOB, handle: '李雷' }]
    expect(encodeMentions('cc @Zoë Müller @李雷', p)).toBe(`cc ${tok(ANN, 'Zoë Müller')} ${tok(BOB, '李雷')}`)
  })

  it('output round-trips through extract/parse', () => {
    const out = encodeMentions('hi @Ann Lee and @Bob', picks)
    expect(extractMentionIds(out)).toEqual([ANN, BOB])
    expect(stripMentions(out)).toBe('hi @Ann Lee and @Bob')
  })
})

describe('validateComment', () => {
  it('trims and accepts', () => expect(validateComment('  hi  ')).toEqual({ ok: true, content: 'hi' }))
  it('rejects blank', () => expect(validateComment('  \n ')).toMatchObject({ ok: false }))
  it('accepts exactly the limit and rejects one over', () => {
    expect(validateComment('x'.repeat(MAX_COMMENT_LENGTH))).toMatchObject({ ok: true })
    expect(validateComment('x'.repeat(MAX_COMMENT_LENGTH + 1))).toMatchObject({ ok: false })
  })
})

describe('decodeMentions (editing a stored comment)', () => {
  const handles = buildHandles(members)

  it('shows tokens as readable @Name and reports who was picked', () => {
    const stored = `hi ${encodeMention(members[0])} and ${encodeMention(members[1])}`
    expect(decodeMentions(stored, handles)).toEqual({
      text: 'hi @Ann Lee and @Bob Stone',
      picks: [{ id: ANN, handle: 'Ann Lee' }, { id: BOB, handle: 'Bob Stone' }],
    })
  })

  it('uses the CURRENT handle when the person was renamed since', () => {
    const stored = `@[Old Name](user:${ANN})`
    expect(decodeMentions(stored, handles).text).toBe('@Ann Lee')
  })

  it('a person who left the workspace becomes plain text with no pick', () => {
    const stored = '@[Gone Person](user:99999999-9999-4999-8999-999999999999) hello'
    expect(decodeMentions(stored, handles)).toEqual({ text: '@Gone Person hello', picks: [] })
  })

  it('lists a person once however often they are mentioned', () => {
    const t = encodeMention(members[0])
    expect(decodeMentions(`${t} ${t}`, handles).picks).toHaveLength(1)
  })

  it('ROUND TRIP: edit without changing anything and the stored text is identical', () => {
    const stored = `thanks ${encodeMention(members[0])}, cc ${encodeMention(members[1])}!`
    const { text, picks } = decodeMentions(stored, handles)
    expect(encodeMentions(text, picks)).toBe(stored)
  })

  it('leaves plain text alone', () => {
    expect(decodeMentions('no mentions @ here', handles)).toEqual({ text: 'no mentions @ here', picks: [] })
  })
})
