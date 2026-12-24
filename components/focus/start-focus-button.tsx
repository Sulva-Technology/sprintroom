'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Timer, Loader2 } from 'lucide-react'
import { startFocusSession } from '@/app/actions/focus'
import { useFocusSound } from '@/hooks/use-focus-sound'

export function StartFocusButton({ 
  taskId, 
  projectId,
  className,
  variant = 'default',
  size = 'default',
  minutes = 25,
  label = 'Start Focus'
}: { 
  taskId: string
  projectId: string
  className?: string
  variant?: "default" | "destructive" | "outline" | "secondary" | "ghost" | "link"
  size?: "default" | "sm" | "lg" | "icon"
  minutes?: number
  label?: string
}) {
  const [isLoading, setIsLoading] = useState(false)
  const { playSound } = useFocusSound()

  const handleStart = async () => {
    playSound('focus-start')
    setIsLoading(true)
    const res = await startFocusSession(taskId, projectId, minutes)
    if (res?.error) {
      alert(res.error)
      setIsLoading(false)
    }
  }

  return (
    <Button 
      variant={variant}
      size={size}
      className={className}
      onClick={handleStart}
      disabled={isLoading}
    >
      {isLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Timer className="w-4 h-4 mr-2" />}
      {isLoading ? 'Starting...' : label}
    </Button>
  )
}
