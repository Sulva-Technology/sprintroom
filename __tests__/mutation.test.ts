import { describe, expect, it } from 'vitest'
import { mutationError, runMutation } from '@/lib/tasks/mutation'

describe('mutationError', () => {
  it('is null for success shapes', () => {
    expect(mutationError({ success: true })).toBeNull()
    expect(mutationError(undefined)).toBeNull()
    expect(mutationError({})).toBeNull()
  })
  it('reads string and object errors', () => {
    expect(mutationError({ error: 'Nope' })).toBe('Nope')
    expect(mutationError({ success: false, error: { message: 'Denied' } })).toBe('Denied')
  })
  it('falls back when the failure carries no message', () => {
    expect(mutationError({ success: false }, 'fb')).toBe('fb')
    expect(mutationError({ error: {} }, 'fb')).toBe('fb')
  })
})

describe('runMutation', () => {
  it('resolves to null on success', async () => {
    await expect(runMutation(async () => ({ success: true }))).resolves.toBeNull()
  })
  it('resolves (never rejects) with a message when the action throws', async () => {
    await expect(runMutation(async () => { throw new Error('boom') }, 'custom')).resolves.toBe('custom')
  })
  it('passes through a returned failure', async () => {
    await expect(runMutation(async () => ({ error: 'RLS denied' }))).resolves.toBe('RLS denied')
  })
})
