import { describe, expect, it } from 'vitest'
import { describeNotification } from '@/lib/notifications'
import { getUserNotificationSubscription } from '@/lib/realtime-subscriptions'

describe('describeNotification', () => {
  it('describes each event type', () => {
    expect(describeNotification({ type: 'assigned', actorName: 'Ada', taskTitle: 'Ship v2', body: null })).toBe('Ada assigned you "Ship v2"')
    expect(describeNotification({ type: 'comment', actorName: 'Ada', taskTitle: 'Ship v2', body: 'looks good' })).toBe(
      'Ada commented on "Ship v2": looks good'
    )
    expect(describeNotification({ type: 'blocked', actorName: 'Ada', taskTitle: 'Ship v2', body: 'waiting on API' })).toBe(
      'Ada marked "Ship v2" blocked: waiting on API'
    )
  })
  it('describes a mention, and never shows raw mention markup', () => {
    expect(describeNotification({ type: 'mention', actorName: 'Ada', taskTitle: 'Ship v2', body: 'hey @Bo, look' })).toBe(
      'Ada mentioned you on "Ship v2": hey @Bo, look'
    )
    const raw = 'hey @[Bo](user:22222222-2222-4222-8222-222222222222), look'
    expect(describeNotification({ type: 'mention', actorName: 'Ada', taskTitle: 'T', body: raw })).toBe('Ada mentioned you on "T": hey @Bo, look')
    expect(describeNotification({ type: 'comment', actorName: 'Ada', taskTitle: 'T', body: raw })).toBe('Ada commented on "T": hey @Bo, look')
  })
  it('falls back gracefully when names are missing', () => {
    expect(describeNotification({ type: 'assigned', actorName: null, taskTitle: null, body: null })).toBe('Someone assigned you a task')
  })
})

describe('notification realtime subscription', () => {
  it('listens for new rows addressed to the user', () => {
    expect(getUserNotificationSubscription('user-1')).toEqual({
      event: 'INSERT',
      schema: 'public',
      table: 'notifications',
      filter: 'user_id=eq.user-1',
    })
  })
})
