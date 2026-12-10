/**
 * @mentions in comments.
 *
 * A mention is stored in the comment text as a token: `@[Ann Lee](user:<uuid>)`. The id is what matters: it survives
 * a rename, and the database (the notification trigger) finds it with the same pattern, so the two must agree.
 * The label is only a fallback for display when the person is no longer a member.
 *
 * Nothing here grants access. Anyone can type a token for any uuid; the trigger only notifies people who are members
 * of the task's workspace, and it caps how many it will notify per comment (MAX_MENTIONS).
 */

export const MAX_MENTIONS = 20

export type MentionMember = { id: string; full_name?: string | null; name?: string | null; email?: string | null }

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
/** Keep in sync with the regexp in supabase/migrations/*_mentions.sql. */
export const MENTION_PATTERN = `@\\[([^\\]\\[\\n]{1,80})\\]\\(user:(${UUID})\\)`

const displayName = (m: MentionMember): string => (m.full_name || m.name || m.email || 'Member').trim()

/** A name safe to put inside the token: no brackets/parens/newlines, bounded length. */
export function sanitizeMentionName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').replace(/[[\]()]/g, '').trim().slice(0, 80)
  return clean || 'Member'
}

export function encodeMention(member: MentionMember): string {
  return `@[${sanitizeMentionName(displayName(member))}](user:${member.id.toLowerCase()})`
}

/** Distinct mentioned user ids in order of first appearance, capped. */
export function extractMentionIds(content: string): string[] {
  const seen = new Set<string>()
  for (const m of content.matchAll(new RegExp(MENTION_PATTERN, 'g'))) {
    seen.add(m[2].toLowerCase())
    if (seen.size >= MAX_MENTIONS) break
  }
  return Array.from(seen)
}

export type CommentSegment = { type: 'text'; text: string } | { type: 'mention'; userId: string; label: string }

/** Split a comment into plain text and mentions, for rendering. Never produces empty text segments. */
export function parseComment(content: string): CommentSegment[] {
  const out: CommentSegment[] = []
  let last = 0
  for (const m of content.matchAll(new RegExp(MENTION_PATTERN, 'g'))) {
    const start = m.index ?? 0
    if (start > last) out.push({ type: 'text', text: content.slice(last, start) })
    out.push({ type: 'mention', userId: m[2].toLowerCase(), label: m[1] })
    last = start + m[0].length
  }
  if (last < content.length) out.push({ type: 'text', text: content.slice(last) })
  return out
}

/** Tokens -> `@Name`, for places that show plain text (inbox, push, CSV). */
export function stripMentions(content: string): string {
  return content.replace(new RegExp(MENTION_PATTERN, 'g'), '@$1')
}

// ------------------------------------------------------------------ composer

/** The `@query` being typed right before the caret, or null. A mention must start a word (so e-mails don't trigger it). */
export function activeMentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at === -1) return null
  if (at > 0 && !/\s/.test(before[at - 1])) return null
  const query = before.slice(at + 1)
  // A name may contain one space ("Ann L"), but a token, a second '@', a newline or leading space means this is not a mention.
  if (/[\n[\]()@]/.test(query) || /^\s/.test(query) || (query.match(/ /g) ?? []).length > 1 || query.length > 40) return null
  return { start: at, query }
}

/** Members matching what was typed: prefix matches on any name word first, then substring; stable otherwise. */
export function filterMembers<T extends MentionMember>(members: T[], query: string, limit = 6): T[] {
  const q = query.trim().toLowerCase()
  const name = (m: T) => displayName(m).toLowerCase()
  if (!q) return members.slice(0, limit)
  const starts: T[] = []
  const contains: T[] = []
  for (const m of members) {
    const n = name(m)
    if (n.startsWith(q) || n.split(/\s+/).some((w) => w.startsWith(q))) starts.push(m)
    else if (n.includes(q) || (m.email ?? '').toLowerCase().startsWith(q)) contains.push(m)
  }
  return [...starts, ...contains].slice(0, limit)
}

export type MentionPick = { id: string; handle: string }

/**
 * What each member is called inside the textbox while composing: their name, made unique when two members share it
 * (otherwise picking the second "Sam" would be indistinguishable from the first when the text is converted on send).
 */
export function buildHandles(members: MentionMember[]): Map<string, string> {
  const base = (m: MentionMember) => sanitizeMentionName(displayName(m))
  const counts = new Map<string, number>()
  for (const m of members) counts.set(base(m).toLowerCase(), (counts.get(base(m).toLowerCase()) ?? 0) + 1)

  const handles = new Map<string, string>()
  const used = new Set<string>()
  for (const m of members) {
    let handle = base(m)
    if ((counts.get(handle.toLowerCase()) ?? 0) > 1) {
      const hint = (m.email ?? '').split('@')[0] || m.id.slice(0, 4)
      handle = `${handle} ${hint}`.slice(0, 80)
    }
    let unique = handle
    for (let n = 2; used.has(unique.toLowerCase()); n++) unique = `${handle} ${n}`
    used.add(unique.toLowerCase())
    handles.set(m.id, unique)
  }
  return handles
}

/** Replace the `@query` being typed with `@handle ` and report where the caret goes. */
export function insertHandle(text: string, caret: number, start: number, handle: string): { text: string; caret: number } {
  const inserted = `@${handle} `
  return { text: text.slice(0, start) + inserted + text.slice(caret), caret: start + inserted.length }
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Turn the composing text (`hi @Ann Lee`) into stored text (`hi @[Ann Lee](user:<id>)`), for the mentions the person
 * picked. Only an exact `@handle` at a word boundary converts, so `@Annabel` is not mistaken for `@Ann`, an e-mail
 * address is left alone, and a mention whose text was edited away is simply dropped. Done in one pass over the original
 * text so a produced token is never re-scanned.
 */
export function encodeMentions(text: string, picks: MentionPick[]): string {
  if (picks.length === 0) return text
  const byHandle = new Map(picks.map((p) => [p.handle.toLowerCase(), p]))
  const alternation = [...byHandle.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|')
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_@\\[])@(${alternation})(?![\\p{L}\\p{N}_])`, 'giu')
  return text.replace(re, (whole, lead: string, handle: string) => {
    const pick = byHandle.get(handle.toLowerCase())
    return pick ? `${lead}${encodeMention({ id: pick.id, full_name: pick.handle })}` : whole
  })
}

/**
 * The inverse of encodeMentions, for editing: stored text -> the readable composing text plus the picks it contains.
 * A token for someone who is no longer a member is shown as plain `@Name` (it can no longer notify anyone).
 */
export function decodeMentions(content: string, handles: Map<string, string>): { text: string; picks: MentionPick[] } {
  const picks: MentionPick[] = []
  const text = content.replace(new RegExp(MENTION_PATTERN, 'g'), (_whole, label: string, rawId: string) => {
    const id = rawId.toLowerCase()
    const handle = handles.get(id)
    if (!handle) return `@${label}`
    if (!picks.some((p) => p.id === id)) picks.push({ id, handle })
    return `@${handle}`
  })
  return { text, picks }
}

export const MAX_COMMENT_LENGTH = 4000

export function validateComment(raw: string): { ok: true; content: string } | { ok: false; error: string } {
  const content = raw.trim()
  if (content.length === 0) return { ok: false, error: 'Write something first' }
  if (content.length > MAX_COMMENT_LENGTH) return { ok: false, error: `Comments are limited to ${MAX_COMMENT_LENGTH} characters` }
  return { ok: true, content }
}
