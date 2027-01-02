import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type Me } from '@/api/client'
import { rememberUser, wipeLocalData } from '@/db/identity'
import { db } from '@/db/schema'
import { useSessionStore } from './session'

const me: Me = {
  id: 'user-1',
  email: 'ada@example.com',
  display_name: 'Ada',
  is_admin: false,
  locale: 'en',
  theme: 'system',
  time_format: '24h',
  timezone: 'Europe/Prague',
  week_start: 'monday',
  device_locale: 'en',
  email_reminders_enabled: false,
  home_page_id: null,
  start_screen: 'last',
  hidden_screens: ['starred'],
  new_dataset_count: true,
  new_block_header: true,
  totp_enabled: false,
  has_password: true,
  oidc_linked: false,
}

function respond(status: number, data?: unknown) {
  return { data, error: data, response: new Response(null, { status }) }
}

describe('session start', () => {
  beforeEach(async () => {
    setActivePinia(createPinia())
    await wipeLocalData(db)
  })
  afterEach(() => vi.restoreAllMocks())

  it('opens from the cached profile without waiting for the server', async () => {
    await rememberUser(db, me)
    // A connection that never answers, as on a weak signal.
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => {}))
    const session = useSessionStore()
    await session.start()
    expect(session.user?.id).toBe('user-1')
    expect(session.loaded).toBe(true)
    expect(session.offline).toBe(true)
  })

  it('marks the session expired when the server refuses it later', async () => {
    await rememberUser(db, me)
    vi.spyOn(api, 'GET').mockResolvedValue(respond(401, { code: 'unauthorized', message: '' }))
    const session = useSessionStore()
    await session.start()
    await vi.waitFor(() => expect(session.expired).toBe(true))
    expect(session.user?.id).toBe('user-1')
  })

  it('takes the fresh profile when the server answers', async () => {
    await rememberUser(db, me)
    vi.spyOn(api, 'GET').mockResolvedValue(respond(200, { ...me, display_name: 'Ada L.' }))
    const session = useSessionStore()
    await session.start()
    await vi.waitFor(() => expect(session.offline).toBe(false))
    expect(session.user?.display_name).toBe('Ada L.')
  })

  it('keeps a change made while the profile was being fetched', async () => {
    await rememberUser(db, me)
    let answer: (value: unknown) => void = () => {}
    vi.spyOn(api, 'GET').mockReturnValue(new Promise((resolve) => (answer = resolve)))
    vi.spyOn(api, 'PATCH').mockResolvedValue(respond(200, me) as never)
    const session = useSessionStore()
    await session.start()
    await session.updateProfile({ hidden_screens: ['today'] })
    await session.updateProfile({ theme: 'dark' })
    // The profile as it was before the changes.
    answer(respond(200, me))
    await vi.waitFor(() => expect(session.offline).toBe(false))
    expect(session.user).toMatchObject({ hidden_screens: ['today'], theme: 'dark' })
  })

  it('sends profile changes one request at a time', async () => {
    await rememberUser(db, me)
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => {}))
    const answers: (() => void)[] = []
    const patch = vi.spyOn(api, 'PATCH').mockImplementation((() => {
      return new Promise((resolve) => answers.push(() => resolve(respond(200, me))))
    }) as never)
    const session = useSessionStore()
    await session.start()
    const first = session.updateProfile({ hidden_screens: ['today'] })
    await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    // The sync finishing asks for the same change again, and another one is made.
    const again = session.sendProfile()
    const second = session.updateProfile({ hidden_screens: ['today', 'starred'] })
    await vi.waitFor(() => expect(session.user?.hidden_screens).toHaveLength(2))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(patch).toHaveBeenCalledTimes(1)
    answers[0]!()
    await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(2))
    expect(patch.mock.calls[1]![1]).toMatchObject({
      body: { hidden_screens: ['today', 'starred'] },
    })
    answers[1]!()
    await Promise.all([first, again, second])
    expect(patch).toHaveBeenCalledTimes(2)
  })

  it('waits for the server when nothing is cached', async () => {
    vi.spyOn(api, 'GET').mockResolvedValue(respond(401, { code: 'unauthorized', message: '' }))
    const session = useSessionStore()
    await session.start()
    expect(session.user).toBeNull()
    expect(session.expired).toBe(false)
  })
})
