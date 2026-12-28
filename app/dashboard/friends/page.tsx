import { createClient } from '@/lib/supabase/server'
import { getFriends } from '@/app/actions/friends'
import { getRhythms } from '@/app/actions/rhythm'
import { Quote } from '@/components/common/quote'
import { FriendsView, type MyHabit } from '@/components/friends/friends-view'
import { NOT_READY } from '@/lib/friends'
import { dateKeyInTimeZone } from '@/lib/tasks/my-day'

export default async function FriendsPage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const [{ code }, { friends, myPromise, ready }, rhythms, { data: profile }] = await Promise.all([
    searchParams,
    getFriends(),
    getRhythms(),
    supabase.from('profiles').select('timezone').eq('id', user.id).single(),
  ])

  const habits: MyHabit[] = rhythms.flatMap((r) => {
    const rows = r.weekly_rhythm_tasks as { title: string; shared?: boolean }[]
    return Array.from(new Set(rows.map((t) => t.title)), (title) => ({
      templateId: r.id as string,
      title,
      shared: rows.some((t) => t.title === title && t.shared === true),
    }))
  })

  return (
    <div className="glass-page">
      <div className="mx-auto w-full max-w-3xl space-y-8 pb-12">
        <header>
          <h1 className="text-3xl font-bold tracking-tight">Friends</h1>
          <p className="mt-1 text-muted-foreground">Keep each other going. Friends only see the habits you choose to share.</p>
          <Quote moment="team" dateKey={dateKeyInTimeZone(new Date(), profile?.timezone)} className="mt-2" />
        </header>
        {ready ? (
          <FriendsView friends={friends} habits={habits} myPromise={myPromise} startCode={typeof code === 'string' ? code.slice(0, 40) : ''} />
        ) : (
          <p className="glass p-6">{NOT_READY}</p>
        )}
      </div>
    </div>
  )
}
