'use client'

import { useState } from 'react'
import { TWO_MINUTES } from '@/lib/focus/short'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Timer, Loader2 } from 'lucide-react'
import { createInstantFocusSession } from '@/app/actions/focus'
import { toast } from 'sonner'
import { useFocusSound } from '@/hooks/use-focus-sound'

export function StartFocusButton() {
  const [loading, setLoading] = useState<number | null>(null)
  const { playSound } = useFocusSound()
  const router = useRouter()

  const start = async (minutes: number) => {
    playSound('focus-start')
    setLoading(minutes)
    try {
      const res = await createInstantFocusSession(minutes)
      if (res.success) {
        // The focus tube is rendered by the dashboard layout from server data —
        // refresh so it mounts immediately instead of waiting on realtime.
        router.refresh()
        toast(res.alreadyActive ? 'Focus session already running' : 'Focus Session Started!', {
          description: res.alreadyActive
            ? 'Resumed your current session.'
            : minutes === TWO_MINUTES
              ? 'Just two minutes. Stop after that, or keep going.'
              : 'An instant focus session has begun.',
        })
      } else {
        toast('Failed to start focus session', {
          description: res.error?.message || 'An unknown error occurred.',
        })
      }
    } catch (error: any) {
      console.error('Error starting instant focus session:', error)
      toast('Error', {
        description: error.message || 'An unexpected error occurred.',
      })
    } finally {
      setLoading(null)
    }
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => start(TWO_MINUTES)}
        disabled={loading !== null}
        className="h-9 rounded-full bg-white"
      >
        {loading === TWO_MINUTES && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Just 2 min
      </Button>
      <Button
        type="button"
        size="sm"
        onClick={() => start(25)}
        disabled={loading !== null}
        className="rounded-full shadow-sm bg-primary text-primary-foreground h-9"
      >
        {loading === 25 ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Timer className="w-4 h-4 mr-2" />}
        Start Focus
      </Button>
    </>
  )
}
