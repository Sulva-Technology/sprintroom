'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Copy, Flame, Hand, PartyPopper, Send } from 'lucide-react'
import { toast } from 'sonner'
import { createFriendCode, joinFriend, leaveFriend, savePromise, sendFriendNote, setHabitShared } from '@/app/actions/friends'
import { HabitChain } from '@/components/common/habit-chain'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { defaultNote, firstName, friendLine, friendState, inviteText, NOTE_MAX, PROMISE_MAX, type FriendCard, type NoteKind } from '@/lib/friends'
import { streakLabel } from '@/lib/habits'
import { cn } from '@/lib/utils'
import { FriendAvatar } from './friend-avatar'

export type MyHabit = { templateId: string; title: string; shared: boolean }

const OFFLINE = 'Could not reach the server. Check your connection and try again.'

/** Runs one server action at a time and says so when it fails. */
function useRun() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  function run<T extends { success: true } | { success: false; error: string }>(action: () => Promise<T>, then?: (res: Extract<T, { success: true }>) => void) {
    startTransition(async () => {
      const res = await action().catch(() => ({ success: false as const, error: OFFLINE }))
      if (!res.success) {
        toast.error(res.error)
        return
      }
      then?.(res as Extract<T, { success: true }>)
      router.refresh()
    })
  }
  return { pending, run }
}

function Pill({ solid, className, ...props }: React.ComponentProps<'button'> & { solid?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold outline-none transition active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50',
        solid ? 'bg-foreground text-white hover:opacity-90' : 'border border-white bg-white/60 text-foreground shadow-sm hover:bg-white/90',
        className,
      )}
    />
  )
}

export function FriendsView({ friends, habits, myPromise, startCode }: { friends: FriendCard[]; habits: MyHabit[]; myPromise: string | null; startCode: string }) {
  return (
    <>
      {friends.length > 0 && (
        <ul className="space-y-5">
          {friends.map((f) => (
            <li key={f.id}>
              <Friend friend={f} />
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-5 md:grid-cols-2">
        <Invite first={friends.length === 0} />
        <Join startCode={startCode} />
      </div>
      <Sharing habits={habits} hasFriends={friends.length > 0} />
      <MyPromise saved={myPromise} />
    </>
  )
}

function Friend({ friend }: { friend: FriendCard }) {
  const { pending, run } = useRun()
  const [words, setWords] = useState('')
  const [leaving, setLeaving] = useState(false)
  const who = firstName(friend.name)
  const slipping = friendState(friend.habits) === 'slipping'

  function send(kind: NoteKind) {
    run(
      () => sendFriendNote({ friendId: friend.friendId, kind, body: words.trim() || defaultNote(kind, friend.habits) }),
      () => {
        setWords('')
        toast.success(kind === 'cheer' ? `${who} will feel that.` : `Nudge sent to ${who}.`)
      },
    )
  }

  return (
    <article className="glass p-5 md:p-6">
      <div className="flex items-center gap-4">
        <FriendAvatar name={friend.name} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold">{friend.name}</h2>
          <p className={cn('text-sm', slipping ? 'font-medium text-amber-900' : 'text-muted-foreground')}>{friendLine(friend.name, friend.habits)}</p>
        </div>
      </div>

      {friend.lastNote && (
        <p className="mt-4 rounded-2xl bg-teal-100/70 px-4 py-3 text-sm text-teal-950">
          <span className="font-semibold">{who} {friend.lastNote.kind === 'cheer' ? 'cheered you on' : 'nudged you'}:</span> {friend.lastNote.body}
        </p>
      )}
      {friend.promise && (
        <p className="mt-4 text-sm">
          <span className="font-semibold">Promise:</span> {friend.promise}
        </p>
      )}

      {friend.habits.length > 0 && (
        <ul className="mt-5 space-y-4">
          {friend.habits.map((h) => (
            <li key={h.key}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3">
                <h3 className="min-w-0 font-semibold">{h.title}</h3>
                <p className="flex shrink-0 items-center gap-1 text-sm font-semibold">
                  {h.doneToday && <Flame className="h-4 w-4 text-orange-600" aria-hidden="true" />}
                  {streakLabel(h.streak) ?? 'No streak yet'}
                </p>
              </div>
              <HabitChain chain={h.chain} />
            </li>
          ))}
        </ul>
      )}

      {!(friend.cheeredToday && friend.nudgedToday) && (
        <Input
          value={words}
          onChange={(e) => setWords(e.target.value)}
          maxLength={NOTE_MAX}
          placeholder="Your own words, or leave it to us"
          aria-label={`Your own words for ${who}`}
          className="mt-5 h-11 rounded-full border-white bg-white/60 px-4"
        />
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Pill solid={!slipping} disabled={pending || friend.cheeredToday} onClick={() => send('cheer')}>
          <PartyPopper className="h-4 w-4" aria-hidden="true" />
          {friend.cheeredToday ? 'Cheered today' : 'Cheer'}
        </Pill>
        <Pill solid={slipping} disabled={pending || friend.nudgedToday} onClick={() => send('nudge')}>
          <Hand className="h-4 w-4" aria-hidden="true" />
          {friend.nudgedToday ? 'Nudged today' : 'Nudge'}
        </Pill>
        {leaving ? (
          <span className="ml-auto flex items-center gap-2">
            <Pill onClick={() => setLeaving(false)}>Keep</Pill>
            <Pill disabled={pending} className="text-red-800" onClick={() => run(() => leaveFriend(friend.id))}>Yes, remove</Pill>
          </span>
        ) : (
          <button type="button" onClick={() => setLeaving(true)} className="tap ml-auto text-sm font-medium text-muted-foreground hover:underline">
            Remove
          </button>
        )}
      </div>
      {leaving && <p className="mt-2 text-sm text-muted-foreground">You will both stop seeing each other&apos;s habits.</p>}
    </article>
  )
}

function Invite({ first }: { first: boolean }) {
  const { pending, run } = useRun()
  const [code, setCode] = useState<string | null>(null)
  const message = () => inviteText(code!, `${window.location.origin}/dashboard/friends?code=${code}`)

  async function share() {
    if (navigator.share) {
      // Closing the share sheet is not an error.
      await navigator.share({ text: message() }).catch(() => undefined)
      return
    }
    await copy()
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(message())
      toast.success('Copied. Paste it to your friend.')
    } catch {
      toast.error('Could not copy. Read the code out instead.')
    }
  }

  return (
    <section className="glass flex flex-col p-5 md:p-6">
      <h2 className="text-lg font-bold">{first ? 'Invite your first friend' : 'Invite a friend'}</h2>
      {code ? (
        <>
          <p className="my-4 select-all text-center font-mono text-3xl font-bold tracking-widest" aria-label="Your code">{code}</p>
          <p className="mb-4 text-sm text-muted-foreground">Works once, for 7 days. Only give it to someone you trust.</p>
          <div className="mt-auto flex gap-2">
            <Pill solid className="flex-1" onClick={share}><Send className="h-4 w-4" aria-hidden="true" />Send</Pill>
            <Pill onClick={copy}><Copy className="h-4 w-4" aria-hidden="true" />Copy</Pill>
          </div>
        </>
      ) : (
        <>
          <p className="mb-4 mt-1 text-sm text-muted-foreground">Get a code and send it on WhatsApp, by text, anywhere.</p>
          <Pill solid className="mt-auto" disabled={pending} onClick={() => run(createFriendCode, (res) => setCode(res.code))}>Get a code</Pill>
        </>
      )}
    </section>
  )
}

function Join({ startCode }: { startCode: string }) {
  const { pending, run } = useRun()
  const [code, setCode] = useState(startCode)
  return (
    <form
      className="glass flex flex-col p-5 md:p-6"
      onSubmit={(e) => {
        e.preventDefault()
        run(() => joinFriend(code), () => {
          setCode('')
          toast.success("You're in it together now.")
        })
      }}
    >
      <h2 className="text-lg font-bold">Got a code?</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">Type the one your friend sent you.</p>
      <div className="mt-auto flex gap-2">
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ABCD-EFGH"
          aria-label="Friend's code"
          autoComplete="off"
          maxLength={40}
          className="h-11 min-w-0 flex-1 rounded-full border-white bg-white/60 px-4 font-mono tracking-wider"
        />
        <Pill solid type="submit" disabled={pending || !code.trim()}>Join</Pill>
      </div>
    </form>
  )
}

function Sharing({ habits, hasFriends }: { habits: MyHabit[]; hasFriends: boolean }) {
  const { run } = useRun()
  // What was just tapped, until the server's answer replaces it.
  const [tapped, setTapped] = useState<Record<string, boolean>>({})
  return (
    <section className="glass p-5 md:p-6">
      <h2 className="text-lg font-bold">What friends see</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">Only the habits you switch on, with their streak. Never your tasks, notes or work.</p>
      {hasFriends && habits.length > 0 && !habits.some((h) => h.shared) && (
        <p className="mb-2 text-sm font-medium text-amber-900">You share nothing yet, so your friends can&apos;t cheer you on.</p>
      )}
      {habits.length === 0 ? (
        <Link href="/dashboard/rhythms" className="tap font-medium text-primary hover:underline">Start a habit first</Link>
      ) : (
        <ul>
          {habits.map((h) => {
            const key = `${h.templateId}::${h.title}`
            const on = tapped[key] ?? h.shared
            return (
              <li key={key}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  onClick={() => {
                    setTapped((t) => ({ ...t, [key]: !on }))
                    run(async () => {
                      const res = await setHabitShared(h.templateId, h.title, !on).catch(() => ({ success: false as const, error: OFFLINE }))
                      if (!res.success) setTapped((t) => ({ ...t, [key]: on }))
                      return res
                    })
                  }}
                  className="flex min-h-12 w-full items-center justify-between gap-4 rounded-xl text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {h.title}
                  <span className={cn('flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors', on ? 'bg-primary' : 'bg-slate-900/15')}>
                    <span className={cn('h-6 w-6 rounded-full bg-white shadow transition-transform', on && 'translate-x-5')} />
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function MyPromise({ saved }: { saved: string | null }) {
  const { pending, run } = useRun()
  const [text, setText] = useState(saved ?? '')
  return (
    <section className="glass p-5 md:p-6">
      <h2 className="text-lg font-bold">Your promise</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">Say what you will do, and what it costs you if you miss twice. Your friends can read it.</p>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={PROMISE_MAX}
        placeholder="I will read one page every day. If I miss twice, I buy lunch."
        aria-label="Your promise"
        className="min-h-24 rounded-2xl border-white bg-white/60 px-4 py-3"
      />
      <Pill
        solid
        className="mt-3"
        disabled={pending || text.trim() === (saved ?? '')}
        onClick={() => run(() => savePromise(text), () => toast.success(text.trim() ? 'Your friends can see it now.' : 'Promise taken down.'))}
      >
        {saved && !text.trim() ? 'Take it down' : 'Save promise'}
      </Pill>
    </section>
  )
}
