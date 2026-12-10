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
  it('lets a Next redirect through instead of reporting it as a failed save', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/dashboard;307;' })
    await expect(runMutation(async () => { throw redirect })).rejects.toBe(redirect)
  })
  it('lets notFound through too, but still swallows ordinary errors that merely have a digest', async () => {
    const nf = Object.assign(new Error('x'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })
    await expect(runMutation(async () => { throw nf })).rejects.toBe(nf)
    const other = Object.assign(new Error('x'), { digest: '12345' })
    await expect(runMutation(async () => { throw other }, 'fb')).resolves.toBe('fb')
  })
})
