'use client'

import { useState, useEffect, useRef } from 'react'
import { FocusTubePill } from './focus-tube-pill'
import { FocusTubeExpanded } from './focus-tube-expanded'
import { FocusPopoutWindow } from './focus-popout-window'
import { useFocusTimer } from '@/hooks/use-focus-timer'
import { useFocusSound } from '@/hooks/use-focus-sound'
import { useFocusNotifications } from '@/hooks/use-focus-notifications'
import { useTicking } from '@/hooks/use-ticking'
import { useDocumentPictureInPicture } from '@/hooks/use-document-picture-in-picture'
import { incrementDistraction, cancelFocusSession, completeFocusSession, pauseFocusSession, resumeFocusSession, stopFocusClock } from '@/app/actions/focus'
import { addToSyncQueue } from '@/lib/offline/sync-queue'
import { runMutation } from '@/lib/tasks/mutation'
import { computeActualSeconds } from '@/lib/focus/actual'
import { toast } from 'sonner'
import { ExternalLink } from 'lucide-react'

interface FocusTubeProps {
  initialSession: any
}

export function FocusTube({ initialSession }: FocusTubeProps) {
  const [session, setSession] = useState<any>(initialSession)
  const [expanded, setExpanded] = useState(false)
  const [distractions, setDistractions] = useState<number>(initialSession?.distractions_count || 0)
  const [pausedAt, setPausedAt] = useState<string | null>(initialSession?.paused_at ?? null)
  const [bankedPausedSeconds, setBankedPausedSeconds] = useState<number>(initialSession?.total_paused_seconds ?? 0)
  const [actualSeconds, setActualSeconds] = useState<number | null>(initialSession?.actual_seconds ?? null)

  // The same session can change elsewhere (paused or stopped in another tab or on another device). The provider
  // hands down the fresh row; follow it so every open copy of the timer shows the same truth. Adjusting state
  // while rendering (keyed on the incoming values) is React's pattern for this, instead of an effect.
  const incomingKey = `${initialSession?.paused_at ?? ''}|${initialSession?.total_paused_seconds ?? 0}|${initialSession?.actual_seconds ?? ''}|${initialSession?.distractions_count ?? 0}`
  const [seenKey, setSeenKey] = useState(incomingKey)
  if (incomingKey !== seenKey) {
    setSeenKey(incomingKey)
    setPausedAt(initialSession?.paused_at ?? null)
    setBankedPausedSeconds(initialSession?.total_paused_seconds ?? 0)
    setActualSeconds(initialSession?.actual_seconds ?? null)
    setDistractions((prev) => Math.max(prev, initialSession?.distractions_count ?? 0))
  }

  const { soundEnabled, toggleSound, playSound } = useFocusSound()
  const { notificationsEnabled, toggleNotifications, showNotification, isSupported: isNotifSupported } = useFocusNotifications()
  const { isSupported: isPopoutSupported, isOpen: isPoppedOut, openPopout, closePopout, popoutWindow } = useDocumentPictureInPicture()

  const {
    remainingSeconds,
    elapsedSeconds,
    progressPercent,
    isComplete,
    isPaused,
    formattedTime,
    hasOneMinuteWarningPassed
  } = useFocusTimer({
    startedAt: session?.started_at,
    durationMinutes: session?.duration_minutes || 25,
    status: session?.status || 'cancelled',
    pausedAt,
    totalPausedSeconds: bankedPausedSeconds,
    actualSeconds,
  })

  const remainingMinutes = Math.ceil(remainingSeconds / 60); // Calculate remaining minutes

  const { tickEnabled, toggleTick } = useTicking({
    elapsedSeconds,
    running: Boolean(session) && session?.status === 'active' && soundEnabled && !isPaused && !isComplete,
  })

  // Sound triggers
  const hasPlayedComplete = useRef(false)
  const hasPlayedWarning = useRef(false)

  useEffect(() => {
    if (!session) return

    if (isComplete && !hasPlayedComplete.current) {
      playSound('focus-complete')
      showNotification('Focus block finished', session.task_title || 'Ready to log your progress.')
      hasPlayedComplete.current = true

      // Auto-expand when complete to prompt note
      if (!expanded && !isPoppedOut) {
        setTimeout(() => setExpanded(true), 0)
      }
    }

    if (hasOneMinuteWarningPassed && !hasPlayedWarning.current) {
      playSound('warning')
      showNotification('One minute left', `Almost done with: ${session.task_title || 'your task'}`)
      hasPlayedWarning.current = true
    }
  }, [isComplete, hasOneMinuteWarningPassed, playSound, showNotification, expanded, isPoppedOut, session])

  const handleAddDistraction = async () => {
    setDistractions(prev => prev + 1)
    if (!navigator.onLine) {
      const payload = { action: 'increment' }
      await addToSyncQueue('increment_distraction', 'focus_session', session.id, payload, session.workspace_id, session.project_id)
      return
    }
    const failure = await runMutation(() => incrementDistraction(session.id), 'Could not record the distraction')
    if (failure) {
      setDistractions(prev => Math.max(0, prev - 1))
      toast.error(failure)
    }
  }

  const handleCancel = async () => {
    if (isPoppedOut) closePopout()

    if (!navigator.onLine) {
       const payload = { action: 'cancel' }
       await addToSyncQueue('cancel_focus_session', 'focus_session', session.id, payload, session.workspace_id, session.project_id)
       setSession(null)
       return
    }

    await cancelFocusSession(session.id)
    setSession(null)
  }

  const handleTogglePause = async () => {
    // Pause state lives on the server so it survives closing the tab; offline it cannot be kept honest.
    if (!navigator.onLine) {
      toast.error('Pausing needs a connection')
      return
    }
    const wasPausedAt = pausedAt
    const wasBanked = bankedPausedSeconds
    if (isPaused) {
      const added = pausedAt
        ? Math.max(0, Math.round((Date.now() - new Date(pausedAt).getTime()) / 1000))
        : 0
      setBankedPausedSeconds((prev) => prev + added)
      setPausedAt(null)
    } else {
      setPausedAt(new Date().toISOString())
    }
    const failure = await runMutation(
      () => (wasPausedAt ? resumeFocusSession(session.id) : pauseFocusSession(session.id)),
      wasPausedAt ? 'Could not resume the session' : 'Could not pause the session',
    )
    if (failure) {
      // Restore exactly what the server still has, so the screen never disagrees with it.
      setPausedAt(wasPausedAt)
      setBankedPausedSeconds(wasBanked)
      toast.error(failure)
    }
  }

  const handleEndEarly = async () => {
    hasPlayedComplete.current = true
    playSound('focus-complete')
    // Fix the time worked right now (instant feedback), then persist it so closing the tab cannot change it.
    setActualSeconds(
      computeActualSeconds({
        startedAt: session.started_at,
        now: Date.now(),
        plannedMinutes: session.duration_minutes || 25,
        pausedAt,
        totalPausedSeconds: bankedPausedSeconds,
      }),
    )
    setPausedAt(null)
    if (!navigator.onLine) return // the stop time rides along with the note when it is saved
    const failure = await runMutation(() => stopFocusClock(session.id), 'Could not save the stop time')
    if (failure) toast.warning('Stop time not saved yet. It will be recorded when you save your note.')
  }

  const handleComplete = async (note: string) => {
    if (isPoppedOut) closePopout()
    const isMeaningful = true

    if (!navigator.onLine) {
      const payload = { note, meaningful: isMeaningful, distractions, actualSeconds }
      await addToSyncQueue('complete_focus_session', 'focus_session', session.id, payload, session.workspace_id, session.project_id)
      setSession(null)
      return
    }

    // A failure must not make the timer vanish: keep it open so the note can be saved again.
    const failure = await runMutation(async () => {
      const res = await completeFocusSession(session.id, note, isMeaningful, distractions, actualSeconds)
      return res
    }, 'Could not save the session. Your note is still here, try again.')
    if (failure) {
      toast.error(failure)
      return
    }
    setSession(null)
  }

  if (!session) return null

  const popoutUiProps = {
    sessionId: session.id,
    taskTitle: session.task_title,
    projectName: session.project_name,
    formattedTime,
    progressPercent,
    isComplete: isComplete || session.status === 'completed',
    distractionCount: distractions,
    soundEnabled,
    toggleSound,
    tickEnabled,
    toggleTick,
    notificationsEnabled,
    toggleNotifications,
    isNotifSupported,
    onCollapse: () => isPoppedOut ? closePopout() : setExpanded(false),
    onAddDistraction: handleAddDistraction,
    onCancel: handleCancel,
    onEndEarly: handleEndEarly,
    onComplete: handleComplete,
    isPopoutSupported,
    onPopout: openPopout,
    isPoppedOut,
    remainingMinutes, // Pass remainingMinutes
    isPaused,
    onTogglePause: handleTogglePause
  }

  return (
    <>
      <div className="fixed z-50 bottom-4 right-4 sm:bottom-6 sm:right-6 pointer-events-none flex flex-col items-end w-full max-w-[calc(100vw-32px)] sm:max-w-md">
        {isPoppedOut ? (
          <div className="pointer-events-auto flex items-center gap-2 px-4 py-2 rounded-full shadow-lg backdrop-blur-md border bg-indigo-50/90 border-indigo-200/60 text-indigo-700">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500"></span>
            </span>
            <span className="text-xs font-semibold">Popped out</span>
          </div>
        ) : !expanded ? (
          <div className="pointer-events-auto">
            <FocusTubePill
              taskTitle={session.task_title}
              formattedTime={formattedTime}
              progressPercent={progressPercent}
              isComplete={isComplete || session.status === 'completed'}
              onExpand={() => setExpanded(true)}
            />
          </div>
        ) : (
          <div className="pointer-events-auto w-full flex justify-end">
            <FocusTubeExpanded {...popoutUiProps} />
          </div>
        )}
      </div>

      {isPoppedOut && popoutWindow && (
        <FocusPopoutWindow pipWindow={popoutWindow}>
          <div className="flex-1 flex items-center justify-center h-full w-full bg-slate-50/50">
            <FocusTubePill
              taskTitle={session.task_title}
              formattedTime={formattedTime}
              progressPercent={progressPercent}
              isComplete={isComplete || session.status === 'completed'}
              onExpand={() => closePopout()}
            />
          </div>
        </FocusPopoutWindow>
      )}
    </>
  )
}