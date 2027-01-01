// @vitest-environment jsdom
import { StrictMode } from 'react'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { takeInvite } from '@/hooks/useAuthentication'
import { ViewerLayout } from '@/layouts/ViewerLayout'
import { publicApi } from '@/lib/axiosInstance'
import { fakeServer, type Call } from '@/lib/axiosInstance/fakeServer'
import { createLocalStore } from '@/services/comments/localStore'
import { roomApi } from '@/services/rooms'
import { useAuth } from '@/store/authSlice'
import { useViewer } from '@/store/viewerSlice'
import type { Comment } from '@/types/comment'
import { ROLES, type HistoryEntry, type Role } from '@/types/session'
import { ReviewPage } from './ReviewPage'

const camera: Comment['camera'] = { position: [1, 1, 1], target: [0, 0, 0] }

vi.mock('@/lib/scan/load', () => ({
  loadScan: async () => ({
    positions: new Float32Array([0, 0, 0]),
    offset: [0, 0, 0],
    count: 1,
    total: 1,
  }),
}))
vi.mock('@/hooks/useIsPhone', () => ({ useIsPhone: () => false }))
// jsdom has no WebGL. This shows what the page passes on.
vi.mock('@/components/layouts/ScanViewer/ScanView', () => ({
  ScanView: ({
    onPick,
    children,
  }: {
    onPick?: (...spot: unknown[]) => void
    children: unknown
  }) => (
    <div>
      {onPick && <button onClick={() => onPick([0, 0, 0], camera)}>Pick</button>}
      {children as React.ReactNode}
    </div>
  ),
}))

type Answer = [number, unknown?] | null

/** One room. Invite codes are "code-Viewer" and "code-Reviewer". A guest key is the name of a role. */
function fakeRoom() {
  const room = {
    down: false,
    closed: false,
    comments: [] as Comment[],
    history: [] as HistoryEntry[],
    /** Answers before the room does. */
    first: null as ((call: Call) => Answer | Promise<Answer>) | null,
  }
  const tokenOf = (guest: string, role: string) =>
    `x.${btoa(JSON.stringify({ guestId: guest, roomId: 'room', role }))}.x`
  const entered = (role: string) =>
    [200, { guestKey: role, token: tokenOf(role, role), role }] as [number, unknown]

  const server = fakeServer((call) => {
    if (room.down) return null
    const special = room.first?.(call)
    if (special) return special
    const body = call.body as Record<string, string>
    const route = `${call.method} ${call.url}`
    if (route === 'GET /health') return [200]
    if (route === 'POST /api/rooms') {
      room.closed = false
      return entered('Lead')
    }
    if (room.closed) return [404]
    if (route === 'POST /api/rooms/join')
      return body.code.startsWith('code-') ? entered(body.code.slice(5)) : [404]
    if (route === 'POST /api/sessions') {
      const full = body.guestKey as Role
      if (!ROLES.includes(full)) return [404]
      const role = body.viewAs ?? full
      return [200, { token: tokenOf(full, role), role }]
    }
    if (!call.token) return [401]
    if (route === 'GET /api/comments') return [200, room.comments]
    if (route === 'GET /api/history') return [200, room.history]
    if (route === 'POST /api/invites') return [200, { code: `code-${body.role}` }]
    return [500]
  })
  publicApi.defaults.adapter = server.adapter
  roomApi.defaults.adapter = server.adapter
  return { room, server }
}

const comment = (number: number, authorId: string, more: Partial<Comment> = {}): Comment => ({
  id: `c${number}`,
  number,
  point: [0, 0, 0],
  camera,
  text: `Text ${number}`,
  status: 'open',
  authorId,
  authorName: 'Basalt 123',
  createdAt: '2026-10-01T09:00:00Z',
  replies: [],
  ...more,
})

let room: ReturnType<typeof fakeRoom>['room']
let server: ReturnType<typeof fakeRoom>['server']

beforeEach(() => {
  vi.stubEnv('VITE_API_URL', 'http://api.test')
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  useAuth.setState(useAuth.getInitialState(), true)
  useViewer.setState(useViewer.getInitialState(), true)
  ;({ room, server } = fakeRoom())
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  focusManager.setFocused(undefined)
})

function open() {
  const router = createMemoryRouter([
    { element: <ViewerLayout />, children: [{ index: true, element: <ReviewPage /> }] },
  ])
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
  return userEvent.setup({
    advanceTimers: (time) => vi.isFakeTimers() && vi.advanceTimersByTime(time),
  })
}

function openAs(role: Role) {
  useAuth.setState({ guestKey: role })
  return open()
}

const row = (number: number) =>
  screen.findByRole('article', { name: new RegExp(`^Comment ${number} `) })
const actions = (article: HTMLElement) =>
  within(article)
    .getAllByRole('button')
    .map((button) => button.textContent)
    .filter((name) => !name!.startsWith('Text'))
const count = (method: string, url: string) => server.count(method, url)

it('joins once with the invite, and takes it out of the address', async () => {
  window.history.replaceState({ kept: true }, '', '/?a=1&invite=code-Reviewer#x')
  const before = window.history.length
  takeInvite()
  expect(window.location.href).toMatch(/\/\?a=1#x$/)
  expect(window.history.length).toBe(before)
  expect(window.history.state).toEqual({ kept: true })

  room.comments = [comment(1, 'x')]
  open()
  await row(1)
  expect(count('POST', '/api/rooms/join')).toBe(1)
  expect(count('POST', '/api/sessions')).toBe(0)
  expect(JSON.parse(localStorage.getItem('drift.guest')!)).toMatchObject({ guestKey: 'Reviewer' })
  expect(sessionStorage).toHaveLength(0)
})

it('says so when the invite is bad, and keeps the room this guest had', async () => {
  room.comments = [comment(1, 'x')]
  useAuth.setState({ guestKey: 'Lead', invite: 'bad' })
  open()
  expect(await screen.findByText(/^That invite doesn’t work\./)).toBeTruthy()
  expect(actions(await row(1))).toContain('Delete')
  expect(count('POST', '/api/rooms/join')).toBe(1)
})

it('shows the comments of this browser until a room is started', async () => {
  await createLocalStore().add({ point: [0, 0, 0], camera, text: 'Mine only' })
  room.comments = [comment(1, 'x')]
  const user = open()
  expect(await screen.findByText('Mine only')).toBeTruthy()
  const start = screen.getByRole<HTMLButtonElement>('button', { name: 'Start a room' })
  await waitFor(() => expect(start.disabled).toBe(false))
  await user.click(start)
  expect(await screen.findByText('Text 1')).toBeTruthy()
  expect(screen.queryByText('Mine only')).toBeNull()
  expect(count('POST', '/api/sessions')).toBe(0)
})

it.each([
  [{ detail: 'No new rooms left today.' }, 'No new rooms left today. Try again tomorrow.'],
  [undefined, 'Too many requests. Wait a minute, then try again.'],
])('tells the two limits apart: %s', async (data, words) => {
  room.first = ({ url }) => (url === '/api/rooms' ? [429, data] : null)
  const user = open()
  const start = await screen.findByRole<HTMLButtonElement>('button', { name: 'Start a room' })
  await waitFor(() => expect(start.disabled).toBe(false))
  await user.click(start)
  expect(await screen.findByText(words)).toBeTruthy()
})

it.each<[Role, string[], string[], boolean]>([
  ['Viewer', [], [], false],
  ['Reviewer', ['Reply', 'Resolve', 'Edit'], ['Reply'], true],
  ['Lead', ['Reply', 'Resolve', 'Edit', 'Delete'], ['Reply', 'Resolve', 'Delete'], true],
])('shows a %s only what that role may do', async (role, own, others, adds) => {
  room.comments = [comment(1, role), comment(2, 'someone else')]
  openAs(role)
  expect(actions(await row(1))).toEqual(own)
  expect(actions(await row(2))).toEqual(others)
  expect(screen.queryByRole('button', { name: 'Pick' }) !== null).toBe(adds)
  expect(screen.queryByText(/ask the lead for a reviewer link/) !== null).toBe(!adds)
  expect(screen.queryByRole('button', { name: 'Invite' }) !== null).toBe(role === 'Lead')
  expect(screen.queryByRole('radiogroup', { name: 'View as' }) !== null).toBe(role !== 'Viewer')
})

it('views as a lower role and back, and keeps what was typed', async () => {
  room.comments = [comment(1, 'Lead')]
  const user = openAs('Lead')
  await user.click(within(await row(1)).getByRole('button', { name: 'Reply' }))
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Reply' })
  await user.type(box, 'Barred down')
  await user.click(screen.getByRole('radio', { name: 'Viewer' }))
  expect(await screen.findByText('You can’t do this with the role you have now.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Invite' })).toBeNull()
  expect(box.isConnected).toBe(true)

  await user.click(screen.getByRole('radio', { name: 'Lead' }))
  await screen.findByRole('button', { name: 'Invite' })
  expect(box.value).toBe('Barred down')
  expect(box.readOnly).toBe(false)
  const asked = server.calls.filter(({ url }) => url === '/api/sessions').map(({ body }) => body)
  expect(asked).toEqual([
    { guestKey: 'Lead' },
    { guestKey: 'Lead', viewAs: 'Viewer' },
    { guestKey: 'Lead' },
  ])
})

it('goes back to this browser when the room has closed, with the draft', async () => {
  const user = openAs('Lead')
  await user.click(await screen.findByRole('button', { name: 'Pick' }))
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment' })
  await user.type(box, 'Loose rock')
  room.closed = true
  await user.click(screen.getByRole('button', { name: 'Post comment' }))
  expect(await screen.findByText(/^This room has closed\./)).toBeTruthy()
  expect(box.isConnected).toBe(true)
  expect(box.value).toBe('Loose rock')
  expect(localStorage.getItem('drift.guest')).toBeNull()
  expect(screen.getByRole('button', { name: 'Start a room' })).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Post comment' }))
  expect(await createLocalStore().list()).toMatchObject([{ text: 'Loose rock' }])
})

it('shows one link for each role, and uses it again', async () => {
  const user = openAs('Lead')
  const invite = await screen.findByRole('button', { name: 'Invite' })
  const link = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Invite link' })
  await user.click(invite)
  expect(document.activeElement?.textContent).toBe('Close')
  await waitFor(async () =>
    expect((await link()).value).toBe(`${window.location.origin}/?invite=code-Reviewer`),
  )
  await user.click(screen.getByRole('radio', { name: 'Viewer' }))
  await waitFor(async () => expect((await link()).value).toMatch(/code-Viewer$/))
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await user.click(screen.getByRole('button', { name: 'Invite' }))
  await user.click(screen.getByRole('button', { name: 'Copy link' }))
  expect(await navigator.clipboard.readText()).toMatch(/code-Reviewer$/)
  expect(await screen.findByText('Reviewer link copied')).toBeTruthy()
  expect(count('POST', '/api/invites')).toBe(2)
})

it('shows the history, and goes back to the comments for a new one', async () => {
  room.comments = [comment(4, 'x')]
  room.history = [
    {
      id: 'h1',
      guestName: 'Slate 200',
      action: 'replied',
      commentId: 'c4',
      commentNumber: 4,
      at: '2026-10-01T09:00:00Z',
    },
  ]
  const user = openAs('Lead')
  await row(4)
  expect(count('GET', '/api/history')).toBe(0)
  await user.click(screen.getByRole('tab', { name: 'History' }))
  expect((await screen.findByText('Slate 200')).parentElement?.textContent).toBe(
    'Slate 200 replied to comment 4',
  )
  await user.click(screen.getByRole('button', { name: 'Pick' }))
  expect(screen.getByRole('textbox', { name: 'Comment' })).toBeTruthy()
  expect(screen.queryByText('Slate 200')).toBeNull()
})

const pass = (time: number) => act(() => vi.advanceTimersByTimeAsync(time))

it('asks again every 10 seconds, not while the tab is hidden, and slower after a 429', async () => {
  vi.useFakeTimers()
  openAs('Lead')
  await pass(100)
  const asked = () => count('GET', '/api/comments')
  const start = asked()
  await pass(30_000)
  expect(asked()).toBe(start + 3)

  act(() => focusManager.setFocused(false))
  await pass(60_000)
  expect(asked()).toBe(start + 3)
  act(() => focusManager.setFocused(true))
  await pass(0)
  expect(asked()).toBe(start + 4)

  room.first = ({ url }) => (url === '/api/comments' ? [429] : null)
  await pass(10_000)
  expect(asked()).toBe(start + 5)
  await pass(50_000)
  expect(asked()).toBe(start + 5)
  await pass(10_000)
  expect(asked()).toBe(start + 6)
})

it('waits for the server, gives up after two minutes, and stays within the limit', async () => {
  vi.useFakeTimers()
  room.down = true
  room.comments = [comment(1, 'x')]
  openAs('Lead')
  await pass(1_000)
  expect(screen.getByText('Waking the server, about a minute.')).toBeTruthy()
  await pass(59_000)
  expect(server.calls.length).toBeLessThanOrEqual(15)
  await pass(65_000)
  expect(screen.getByText('Can’t reach the server. You can still look around.')).toBeTruthy()

  room.down = false
  await act(async () => screen.getByRole('button', { name: 'Try again' }).click())
  await pass(100)
  expect(screen.getByText('Text 1')).toBeTruthy()
  expect(screen.queryByText(/reach the server/)).toBeNull()

  // And again when it goes away later. What was loaded stays.
  room.down = true
  await pass(21_000)
  expect(screen.getByText('Waking the server, about a minute.')).toBeTruthy()
  expect(screen.getByText('Text 1')).toBeTruthy()
  room.down = false
  await pass(6_000)
  expect(screen.queryByText(/^Waking/)).toBeNull()
})

it('does not ask without end when one call fails on a healthy server', async () => {
  vi.useFakeTimers()
  room.first = ({ url }) => {
    if (url === '/health') return new Promise((done) => setTimeout(() => done([200]), 50))
    return url === '/api/comments' ? [503] : null
  }
  openAs('Lead')
  await pass(60_000)
  expect(server.calls.length).toBeLessThan(25)
})

it('without an API, has no rooms and asks nothing', async () => {
  vi.stubEnv('VITE_API_URL', '')
  open()
  await screen.findByRole('button', { name: 'Pick' })
  expect(screen.queryByRole('button', { name: 'Start a room' })).toBeNull()
  expect(server.calls).toEqual([])
})
