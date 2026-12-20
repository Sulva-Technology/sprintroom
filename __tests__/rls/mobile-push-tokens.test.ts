/**
 * Mobile push tokens (migration 20261220090000_mobile_push_tokens.sql).
 *
 * Threat model: a push token is a delivery address for someone's inbox. Another
 * user must not read it, write one in someone else's name, or keep receiving a
 * phone's pushes after that phone is registered to a different account.
 *
 * Same contract as multi-tenant-boundary.test.ts: needs `supabase start`, and
 * FAILS LOUDLY (never skips) when the stack is unreachable.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const URL = process.env.SUPABASE_TEST_URL ?? 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_TEST_ANON_KEY ?? ''
const SERVICE = process.env.SUPABASE_TEST_SERVICE_KEY ?? ''
const PASSWORD = 'Passw0rd!test'

const TOKEN = 'ExponentPushToken[rls-test-device-1]'

let reachable = false
let unreachableReason = 'SUPABASE_TEST_ANON_KEY / SUPABASE_TEST_SERVICE_KEY not set'
let admin: SupabaseClient
const ids: Record<string, string> = {}
const cli: Record<string, SupabaseClient> = {}

async function signIn(email: string): Promise<SupabaseClient> {
  const c = createClient(URL, ANON, { auth: { persistSession: false } })
  const { error } = await c.auth.signInWithPassword({ email, password: PASSWORD })
  if (error) throw error
  return c
}

beforeAll(async () => {
  if (!SERVICE || !ANON) return
  admin = createClient(URL, SERVICE, { auth: { persistSession: false } })
  const probe = await admin.from('mobile_push_tokens').select('id').limit(1)
  if (probe.error) {
    unreachableReason = probe.error.message
    return
  }
  reachable = true

  for (const name of ['pushAlice', 'pushBob']) {
    const email = name.toLowerCase() + '@rls.test'
    const created = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true })
    if (created.data.user) ids[name] = created.data.user.id
    cli[name] = await signIn(email)
  }
}, 120_000)

afterAll(async () => {
  if (!reachable) return
  await admin.from('mobile_push_tokens').delete().eq('token', TOKEN)
  for (const id of Object.values(ids)) await admin.auth.admin.deleteUser(id)
})

function gate() {
  if (!reachable) {
    throw new Error('local Supabase unreachable, so this denial is UNPROVEN: ' + unreachableReason)
  }
}

describe('mobile_push_tokens', () => {
  it('lets a user register their own device through the RPC', async () => {
    gate()
    const { error } = await cli.pushAlice.rpc('register_mobile_push_token', { p_token: TOKEN, p_platform: 'ios' })
    expect(error).toBeNull()
    const { data } = await cli.pushAlice.from('mobile_push_tokens').select('user_id, token')
    expect(data).toEqual([{ user_id: ids.pushAlice, token: TOKEN }])
  })

  it("hides one user's tokens from another", async () => {
    gate()
    const { data } = await cli.pushBob.from('mobile_push_tokens').select('token').eq('token', TOKEN)
    expect(data ?? []).toHaveLength(0)
  })

  it('refuses a direct INSERT, even of a token in the caller own name', async () => {
    gate()
    const { error } = await cli.pushBob
      .from('mobile_push_tokens')
      .insert({ user_id: ids.pushBob, token: 'ExponentPushToken[direct-insert]', platform: 'android' })
    expect(error).not.toBeNull()
  })

  it("cannot delete another user's token", async () => {
    gate()
    await cli.pushBob.from('mobile_push_tokens').delete().eq('token', TOKEN)
    const { data } = await admin.from('mobile_push_tokens').select('user_id').eq('token', TOKEN).single()
    expect(data?.user_id).toBe(ids.pushAlice)
  })

  it('rejects malformed tokens and platforms', async () => {
    gate()
    const bad = await cli.pushBob.rpc('register_mobile_push_token', { p_token: 'https://evil.example', p_platform: 'ios' })
    expect(bad.error).not.toBeNull()
    const badPlatform = await cli.pushBob.rpc('register_mobile_push_token', {
      p_token: 'ExponentPushToken[x]',
      p_platform: 'web',
    })
    expect(badPlatform.error).not.toBeNull()
  })

  it('moves a device to the account that signs in on it, so the previous owner stops getting pushes', async () => {
    gate()
    const { error } = await cli.pushBob.rpc('register_mobile_push_token', { p_token: TOKEN, p_platform: 'android' })
    expect(error).toBeNull()
    const { data } = await admin.from('mobile_push_tokens').select('user_id, platform').eq('token', TOKEN)
    expect(data).toEqual([{ user_id: ids.pushBob, platform: 'android' }])
    const { data: aliceSees } = await cli.pushAlice.from('mobile_push_tokens').select('token')
    expect(aliceSees ?? []).toHaveLength(0)
  })

  it('is not callable signed out', async () => {
    gate()
    const anon = createClient(URL, ANON, { auth: { persistSession: false } })
    const { error } = await anon.rpc('register_mobile_push_token', { p_token: TOKEN, p_platform: 'ios' })
    expect(error).not.toBeNull()
  })
})
