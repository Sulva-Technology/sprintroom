import { describe, expect, it } from 'vitest'

import {
  buildMessages,
  chunk,
  deadTokens,
  notificationTitle,
  type PendingNotification,
} from '../supabase/functions/send-mobile-push/messages'

const note = (over: Partial<PendingNotification>): PendingNotification => ({
  id: 'n1',
  user_id: 'bob',
  type: 'assigned',
  body: null,
  task_id: 't1',
  actor_id: 'ada',
  ...over,
})

describe('send-mobile-push message building', () => {
  const actors = new Map([['ada', 'Ada Lovelace']])
  const tasks = new Map([['t1', 'Ship the mobile app']])

  it('sends one message per device of the recipient, and none to other users', () => {
    const messages = buildMessages(
      [note({})],
      [
        { user_id: 'bob', token: 'ExponentPushToken[phone]' },
        { user_id: 'bob', token: 'ExponentPushToken[tablet]' },
        { user_id: 'carol', token: 'ExponentPushToken[carol]' },
      ],
      actors,
      tasks,
    )
    expect(messages.map((m) => m.to)).toEqual(['ExponentPushToken[phone]', 'ExponentPushToken[tablet]'])
    expect(messages[0]).toMatchObject({
      title: 'Ada Lovelace assigned you a task',
      body: 'Ship the mobile app',
      data: { url: '/task/t1', notificationId: 'n1' },
    })
  })

  it('skips recipients with no registered device', () => {
    expect(buildMessages([note({ user_id: 'nobody' })], [{ user_id: 'bob', token: 'x' }], actors, tasks)).toEqual([])
  })

  it('adds a blocker reason or comment after the task title, without repeating the title', () => {
    const [blocked] = buildMessages(
      [note({ type: 'blocked', body: 'Waiting on legal' })],
      [{ user_id: 'bob', token: 'x' }],
      actors,
      tasks,
    )
    expect(blocked.body).toBe('Ship the mobile app · Waiting on legal')

    // notify_task_changes stores the task title as the body of 'assigned' rows.
    const [assigned] = buildMessages(
      [note({ body: 'Ship the mobile app' })],
      [{ user_id: 'bob', token: 'x' }],
      actors,
      tasks,
    )
    expect(assigned.body).toBe('Ship the mobile app')
  })

  it('falls back to the inbox and to "Someone" when task or actor is gone', () => {
    const [m] = buildMessages(
      [note({ task_id: null, actor_id: null, type: 'comment' })],
      [{ user_id: 'bob', token: 'x' }],
      actors,
      tasks,
    )
    expect(m.title).toBe('Someone commented on your task')
    expect(m.data.url).toBe('/inbox')
    expect(m.body).toBe('Open SprintRoom to see it.')
  })

  it('uses the same copy as the app inbox for every notification type', () => {
    expect(notificationTitle('blocked', ' ')).toBe('Someone marked a task blocked')
    expect(notificationTitle('unknown', 'Ada')).toBe('Ada updated a task')
  })

  it('batches at 100, the Expo per-request limit', () => {
    expect(chunk(Array.from({ length: 250 }, (_, i) => i)).map((c) => c.length)).toEqual([100, 100, 50])
  })

  it('reports only DeviceNotRegistered tokens as dead, matched by position', () => {
    const sent = buildMessages(
      [note({})],
      [
        { user_id: 'bob', token: 'ok' },
        { user_id: 'bob', token: 'gone' },
        { user_id: 'bob', token: 'rate-limited' },
      ],
      actors,
      tasks,
    )
    expect(
      deadTokens(sent, [
        { status: 'ok', id: '1' },
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', details: { error: 'MessageRateExceeded' } },
      ]),
    ).toEqual(['gone'])
  })
})
