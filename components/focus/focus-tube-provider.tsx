'use client'

import { useState, useEffect, useRef } from 'react'
import { FocusTube } from './focus-tube'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import { getUserFocusSessionSubscription } from '@/lib/realtime-subscriptions'
import { decideFocusSync, type FocusChange } from '@/lib/focus/session-sync'

interface FocusTubeProviderProps {
  initialSession: any
  userId: string
}

export function FocusTubeProvider({ initialSession, userId }: FocusTubeProviderProps) {
  const [activeSession, setActiveSession] = useState(
    initialSession?.status === 'active' ? initialSession : null
  )
  const [prevInitialSession, setPrevInitialSession] = useState(initialSession)
  const router = useRouter()
  const [supabase] = useState(() => createClient())

  if (initialSession !== prevInitialSession) {
    setPrevInitialSession(initialSession)
    setActiveSession(initialSession?.status === 'active' ? initialSession : null)
  }

  // Always read the current id through a ref so the long-lived subscription below never acts on a stale session.
  const activeIdRef = useRef<string | null>(activeSession?.id ?? null)
  useEffect(() => {
    activeIdRef.current = activeSession?.id ?? null
  }, [activeSession])

  useEffect(() => {
    let cancelled = false

    const normalize = (full: any) => ({
      ...full,
      task_title: full.tasks?.title || 'Scheduled Focus',
      project_id: full.tasks?.project_id || null,
      project_name: full.tasks?.projects?.name || 'No Project',
      distractions_count: full.distractions_count || 0,
    })

    const load = async (id: string) => {
      const { data: full } = await supabase
        .from('focus_sessions')
        .select('*, tasks(*, projects(*))')
        .eq('id', id)
        .single()
      if (cancelled || !full) return
      // Re-check: it may have ended between the change and this read.
      if (full.status !== 'active') {
        if (activeIdRef.current === full.id) setActiveSession(null)
        return
      }
      setActiveSession(normalize(full))
    }

    // Reconcile with the database: after a laptop sleeps or the network drops, realtime events were missed,
    // so on return ask what is actually running instead of trusting what was last shown.
    const reconcile = async () => {
      const { data: rows } = await supabase
        .from('focus_sessions')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('started_at', { ascending: false })
        .limit(1)
      if (cancelled) return
      const id = rows?.[0]?.id ?? null
      if (!id) {
        if (activeIdRef.current) setActiveSession(null)
        return
      }
      await load(id)
    }

    const channel = supabase
      .channel('focus_sessions_changes')
      .on('postgres_changes', getUserFocusSessionSubscription(userId), async (payload) => {
        const decision = decideFocusSync(activeIdRef.current, payload as unknown as FocusChange)
        if (decision.kind === 'clear') {
          setActiveSession(null)
          router.refresh()
        } else if (decision.kind === 'load') {
          await load(decision.id)
          router.refresh()
        }
      })
      .subscribe()

    const onVisible = () => {
      if (document.visibilityState === 'visible') void reconcile()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', reconcile)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', reconcile)
      supabase.removeChannel(channel)
    }
  }, [router, supabase, userId])

  if (!activeSession) return null

  // Pass a key so that when a new session starts, it completely remounts FocusTube
  return <FocusTube key={activeSession.id} initialSession={activeSession} />
}
