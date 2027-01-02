// @vitest-environment jsdom
import { StrictMode } from 'react'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { session, takeInvite } from '@/hooks/useAuthentication'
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
  const tokenOf = (guest: string, role: string, roomId = 'room') =>
    `x.${btoa(JSON.stringify({ guestId: guest, roomId, role }))}.x`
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
    if (route === 'POST /api/rooms/join' && body.code === 'other')
      return [
        200,
        { guestKey: 'Other', token: tokenOf('Other', 'Reviewer', 'other'), role: 'Reviewer' },
      ]
    if (route === 'POST /api/rooms/join')
      return body.code.startsWith('code-') ? entered(body.code.slice(5)) : [404]
    if (route === 'POST /api/sessions') {
      if (body.guestKey === 'Other')
        return [200, { token: tokenOf('Other', 'Reviewer', 'other'), role: 'Reviewer' }]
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
  [
    { detail: 'Ten already.', reason: 'address' },
    'This network has started 10 rooms today, which is the most. Try again tomorrow.',
  ],
  [undefined, 'Too many requests. Wait a minute, then try again.'],
])('tells the limits apart: %s', async (data, words) => {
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

const savedGuest = () => JSON.parse(localStorage.getItem('drift.guest') ?? 'null')
const saveAs = (role: Role) =>
  localStorage.setItem('drift.guest', JSON.stringify({ guestKey: role, role, invites: {} }))

it('leaves a room after a question to the lead, and shows the comments of this browser again', async () => {
  await createLocalStore().add({ point: [0, 0, 0], camera, text: 'Mine only' })
  room.comments = [comment(1, 'x')]
  const user = open()
  expect(await screen.findByText('Mine only')).toBeTruthy()
  expect(
    screen.getByText(/These comments stay in this browser\. A room starts with its own\./),
  ).toBeTruthy()
  const start = screen.getByRole<HTMLButtonElement>('button', { name: 'Start a room' })
  await waitFor(() => expect(start.disabled).toBe(false))
  await user.click(start)
  await screen.findByText('Text 1')

  await user.click(screen.getByRole('button', { name: 'Leave room' }))
  const dialog = () => screen.getByRole('alertdialog', { name: 'Leave this room?' })
  expect(document.activeElement?.textContent).toBe('Stay in the room')
  await user.click(within(dialog()).getByRole('button', { name: 'Stay in the room' }))
  expect(savedGuest()).toMatchObject({ guestKey: 'Lead' })

  await user.click(screen.getByRole('button', { name: 'Leave room' }))
  await user.click(within(dialog()).getByRole('button', { name: 'Leave room' }))
  expect(await screen.findByText('Mine only')).toBeTruthy()
  expect(screen.queryByText('Text 1')).toBeNull()
  expect(savedGuest()).toBeNull()
  expect(screen.getByRole('button', { name: 'Start a room' })).toBeTruthy()
})

it.each<Role>(['Viewer', 'Reviewer'])('lets a %s leave without a question', async (role) => {
  const user = openAs(role)
  await user.click(await screen.findByRole('button', { name: 'Leave room' }))
  expect(await screen.findByRole('button', { name: 'Start a room' })).toBeTruthy()
  expect(savedGuest()).toBeNull()
})

/** Holds back the answer to a join until the test lets it go. */
function slowJoin(answer: Answer) {
  let letGo!: () => void
  const wait = new Promise<Answer>((done) => (letGo = () => done(answer)))
  room.first = ({ url }) => (url === '/api/rooms/join' ? wait : null)
  return () => act(async () => letGo())
}

const OTHER: Answer = [
  200,
  {
    guestKey: 'Other',
    token: `x.${btoa('{"guestId":"Other","roomId":"other"}')}.x`,
    role: 'Reviewer',
  },
]

it.each<[string, Answer]>([
  ['good', OTHER],
  ['bad', [404]],
])('stays out of every room after leaving during a slow join with a %s invite', async (invite, late) => {
  const answer = slowJoin(late)
  saveAs('Reviewer')
  sessionStorage.setItem('drift.invite', invite)
  useAuth.setState({ guestKey: 'Reviewer', savedRole: 'Reviewer', invite })
  const user = open()
  await waitFor(() => expect(count('POST', '/api/rooms/join')).toBe(1))
  await user.click(screen.getByRole('button', { name: 'Leave room' }))
  await answer()
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(screen.getByRole('button', { name: 'Start a room' })).toBeTruthy()
  expect(savedGuest()).toBeNull()
  expect(sessionStorage).toHaveLength(0)
  expect(useAuth.getState()).toMatchObject({
    guestKey: null,
    invite: null,
    offer: null,
    session: null,
    notice: null,
  })
})

it('still joins when the old room turns out to be closed during a slow join', async () => {
  const answer = slowJoin(OTHER)
  saveAs('Lead')
  useAuth.setState({ guestKey: 'Lead', savedRole: 'Lead', invite: 'other' })
  open()
  await waitFor(() => expect(count('POST', '/api/rooms/join')).toBe(1))
  const join = room.first!
  room.first = (call) => (call.url === '/api/sessions' ? [404] : join(call))
  await act(() => session.renew().catch(() => {}))
  expect(useAuth.getState()).toMatchObject({ guestKey: null, invite: 'other' })
  await answer()
  await waitFor(() => expect(savedGuest()).toMatchObject({ guestKey: 'Other' }))
  expect(screen.queryByText(/^This room has closed/)).toBeNull()
})

it('forgets the offer of another room on leaving', () => {
  const offer = { guestKey: 'Other', token: 'x', role: 'Reviewer' as const }
  useAuth.setState({ guestKey: 'Lead', savedRole: 'Lead', offer })
  useAuth.getState().leave()
  expect(useAuth.getState().offer).toBeNull()
})

it('asks a lead before the invite of another room replaces the key', async () => {
  room.comments = [comment(1, 'x')]
  localStorage.setItem(
    'drift.guest',
    JSON.stringify({ guestKey: 'Lead', role: 'Lead', invites: {} }),
  )
  useAuth.setState({ guestKey: 'Lead', savedRole: 'Lead', invite: 'other' })
  const user = open()
  const dialog = await screen.findByRole('alertdialog', { name: 'Go to the other room?' })
  expect(dialog.textContent).toContain('can’t come back as lead')
  expect(savedGuest()).toMatchObject({ guestKey: 'Lead' })
  await user.click(within(dialog).getByRole('button', { name: 'Stay in my room' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(useAuth.getState()).toMatchObject({ guestKey: 'Lead', offer: null, invite: null })
  expect(actions(await row(1))).toContain('Delete')
})

it('goes to the other room when the lead says so', async () => {
  useAuth.setState({ guestKey: 'Lead', savedRole: 'Lead', invite: 'other' })
  const user = open()
  await user.click(await screen.findByRole('button', { name: 'Go to the other room' }))
  await waitFor(() => expect(savedGuest()).toMatchObject({ guestKey: 'Other', role: 'Reviewer' }))
  expect(count('POST', '/api/rooms/join')).toBe(1)
})

it.each<[string, Role, boolean]>([
  ['a reviewer goes to another room', 'Reviewer', false],
  ['the room of the lead has closed', 'Lead', true],
])('does not ask when %s', async (_, savedRole, closed) => {
  room.first = ({ url }) => (closed && url === '/api/sessions' ? [404] : null)
  useAuth.setState({ guestKey: savedRole, savedRole, invite: 'other' })
  open()
  await waitFor(() => expect(savedGuest()).toMatchObject({ guestKey: 'Other' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.queryByText(/^This room has closed/)).toBeNull()
})

it('does not ask when the invite is for the room of the lead', async () => {
  room.first = ({ url }) =>
    url === '/api/rooms/join'
      ? [
          200,
          {
            guestKey: 'Lead',
            token: `x.${btoa('{"guestId":"Lead","roomId":"room"}')}.x`,
            role: 'Lead',
          },
        ]
      : null
  useAuth.setState({ guestKey: 'Lead', savedRole: 'Lead', invite: 'code-Viewer' })
  open()
  expect(await screen.findByRole('button', { name: 'Invite' })).toBeTruthy()
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

it('says "too many requests" when /health is refused, and waits a minute', async () => {
  vi.useFakeTimers()
  room.first = ({ url }) => (url === '/health' ? [429] : null)
  openAs('Lead')
  await pass(1_000)
  expect(screen.getByText('Too many requests. Wait a minute, then try again.')).toBeTruthy()
  expect(screen.queryByText(/^Waking/)).toBeNull()
  const asked = count('GET', '/health')
  await pass(55_000)
  expect(count('GET', '/health')).toBe(asked)
  room.first = null
  await pass(10_000)
  expect(screen.queryByText(/^Too many/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Invite' })).toBeTruthy()
})

it.each(['Reply', 'Edit'])(
  'keeps an open form when the room closes, and says why: %s',
  async (form) => {
    room.comments = [comment(1, 'Lead')]
    const user = openAs('Lead')
    const article = await row(1)
    await user.click(within(article).getByRole('button', { name: form }))
    const box = within(article).getByRole<HTMLTextAreaElement>('textbox')
    await user.clear(box)
    await user.type(box, 'Barred down')
    room.closed = true
    await user.click(within(article).getByRole('button', { name: /^(Post|Save)/ }))
    expect(
      await within(article).findByText(
        'You are no longer in this comment’s room. Your text is still here.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText(/already deleted/)).toBeNull()
    expect(box.value).toBe('Barred down')
    expect(box.isConnected && box.readOnly).toBe(true)
  },
)

it('does not say that a comment was deleted when the room has closed', async () => {
  room.comments = [comment(1, 'Lead')]
  const user = openAs('Lead')
  await row(1)
  room.closed = true
  await user.click(screen.getByRole('button', { name: 'Resolve' }))
  expect(await screen.findByText(/^This room has closed/)).toBeTruthy()
  await act(() => new Promise((done) => setTimeout(done, 50)))
  expect(screen.queryByText(/already deleted/)).toBeNull()
})

it('puts the focus on the room controls after a lead leaves, and back on the button after staying', async () => {
  const user = openAs('Lead')
  const leave = await screen.findByRole('button', { name: 'Leave room' })
  await user.click(leave)
  await user.click(screen.getByRole('button', { name: 'Stay in the room' }))
  await waitFor(() => expect(document.activeElement).toBe(leave))
  await user.click(leave)
  await user.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave room' }),
  )
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Room' }))
})

it.each(['Leave room', 'Invite'])('closes the question when the room closes: %s', async (name) => {
  const user = openAs('Lead')
  await screen.findByRole('button', { name: 'Invite' })
  await user.click(screen.getByRole('button', { name }))
  const dialog = () => screen.queryByRole(name === 'Invite' ? 'dialog' : 'alertdialog')
  expect(dialog()).toBeTruthy()
  act(() => useAuth.getState().closed('This room has closed.'))
  expect(dialog()).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Start a room' }))
  await screen.findByRole('button', { name: 'Invite' })
  expect(dialog()).toBeNull()
})

/** An answer that the test gives later. */
function held() {
  let resolve!: (answer: Answer) => void
  const promise = new Promise<Answer>((done) => (resolve = done))
  return { promise, resolve }
}

const entry = (guest: string) => ({
  guestKey: guest,
  token: `x.${btoa(JSON.stringify({ guestId: guest, roomId: guest }))}.x`,
  role: 'Lead' as const,
})

it('asks about the other room again after a reload', async () => {
  saveAs('Lead')
  useAuth.setState({ guestKey: 'Lead', savedRole: 'Lead', invite: 'other' })
  open()
  await screen.findByRole('alertdialog', { name: 'Go to the other room?' })
  cleanup()

  // A new copy of the module reads what is saved, as a reload does.
  const reload = async () => {
    vi.resetModules()
    const { offer, guestKey, savedRole, invite } = (
      await import('@/store/authSlice')
    ).useAuth.getState()
    return { offer, guestKey, savedRole, invite }
  }
  useAuth.setState({ ...useAuth.getInitialState(), ...(await reload()) }, true)
  const user = open()
  await user.click(await screen.findByRole('button', { name: 'Go to the other room' }))
  await waitFor(() => expect(savedGuest()).toMatchObject({ guestKey: 'Other' }))
  expect(count('POST', '/api/rooms/join')).toBe(1) // A second join would take another place.
  expect((await reload()).offer).toBeNull()
})

it.each(['refuseOffer', 'leave'] as const)('does not ask again after %s', (answer) => {
  useAuth.getState().enter(entry('Lead'))
  useAuth.getState().holdOffer(entry('Other'))
  expect(sessionStorage).toHaveLength(1)
  useAuth.getState()[answer]()
  expect(sessionStorage).toHaveLength(0)
})

it.each(['{not json', 'null', '{"guestKey":"Other"}', '{"guestKey":"Other","token":"x","role":"Lead"}'])(
  'ignores a saved offer that is damaged: %s',
  async (saved) => {
    saveAs('Lead')
    sessionStorage.setItem('drift.offer', saved)
    vi.resetModules()
    expect((await import('@/store/authSlice')).useAuth.getState().offer).toBeNull()
    expect(sessionStorage).toHaveLength(0)
  },
)

it('does not try a request of the room that was left again in the next room', async () => {
  const late = held()
  room.first = ({ url }) => (url === '/api/comments' ? late.promise : null)
  useAuth.getState().enter(entry('Lead'))
  const asked = roomApi.post('/api/comments', { text: 'For the first room' })
  const refused = expect(asked).rejects.toMatchObject({ response: { status: 401 } })
  await waitFor(() => expect(count('POST', '/api/comments')).toBe(1))
  useAuth.getState().enter(entry('Other'))
  late.resolve([401])
  await refused
  expect(count('POST', '/api/comments')).toBe(1)
  expect(count('POST', '/api/sessions')).toBe(0)
})

it('does not try again when the room is left while the token is renewed', async () => {
  const renewal = held()
  room.first = ({ url }) => (url === '/api/sessions' ? renewal.promise : [401])
  useAuth.getState().enter(entry('Lead'))
  const refused = expect(roomApi.get('/api/comments')).rejects.toMatchObject({
    response: { status: 401 },
  })
  await waitFor(() => expect(count('POST', '/api/sessions')).toBe(1))
  useAuth.getState().enter(entry('Other'))
  renewal.resolve([200, entry('Lead')])
  await refused
  expect(count('GET', '/api/comments')).toBe(1)
})

it('does not use a token request of a room that was left', async () => {
  const slow = held()
  room.first = ({ url, body }) =>
    url !== '/api/sessions'
      ? null
      : (body as { guestKey: string }).guestKey === 'Lead'
        ? slow.promise
        : [200, entry('Other')]
  useAuth.setState({ guestKey: 'Lead' })
  const old = session.renew()
  useAuth.getState().leave()
  useAuth.setState({ guestKey: 'Other' })
  expect(await session.renew()).toBe(entry('Other').token)
  expect(count('POST', '/api/sessions')).toBe(2)

  slow.resolve([200, entry('Lead')])
  await old
  expect(useAuth.getState().session).toMatchObject({ roomId: 'Other' })
})

it('says nothing in a room about damaged comments of this browser', async () => {
  localStorage.setItem('drift.comments', '{not json')
  room.comments = [comment(1, 'x')]
  const user = openAs('Viewer')
  await row(1)
  expect(screen.queryByText(/were damaged/)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Leave room' }))
  expect(await screen.findByText(/were damaged/)).toBeTruthy()
})

it('does not keep a saved offer when this browser has no room any more', async () => {
  sessionStorage.setItem('drift.offer', JSON.stringify(entry('Other')))
  vi.resetModules()
  expect((await import('@/store/authSlice')).useAuth.getState().offer).toBeNull()
  expect(sessionStorage).toHaveLength(0)
})

const openWithOffer = async (answer: () => Answer | Promise<Answer>) => {
  room.first = ({ url, body }) =>
    url === '/api/sessions' && (body as { guestKey: string }).guestKey === 'Other' ? answer() : null
  saveAs('Lead')
  useAuth.setState({ guestKey: 'Lead', savedRole: 'Lead' })
  useAuth.getState().holdOffer(entry('Other'))
  const user = open()
  await user.click(await screen.findByRole('button', { name: 'Go to the other room' }))
  return user
}

it('keeps the room of the lead when the other room has closed by now', async () => {
  room.comments = [comment(1, 'x')]
  await openWithOffer(() => [404])
  expect(
    await screen.findByText('The other room has closed. You are still in your own room.'),
  ).toBeTruthy()
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(savedGuest()).toMatchObject({ guestKey: 'Lead' })
  expect(useAuth.getState()).toMatchObject({ guestKey: 'Lead', offer: null })
  expect(sessionStorage).toHaveLength(0)
  expect(actions(await row(1))).toContain('Delete')
})

it.each<[Answer, string]>([
  [[500], 'Couldn’t open the other room. Try again.'],
  [[429], 'Too many requests. Wait a minute, then try again.'],
])('asks on when it can not tell whether the other room is there: %s', async (answer, words) => {
  const answers = [answer]
  const user = await openWithOffer(() => answers.pop() ?? [200, entry('Other')])
  const dialog = screen.getByRole('alertdialog')
  expect(await within(dialog).findByText(words)).toBeTruthy()
  expect(savedGuest()).toMatchObject({ guestKey: 'Lead' })
  await user.click(within(dialog).getByRole('button', { name: 'Go to the other room' }))
  await waitFor(() => expect(savedGuest()).toMatchObject({ guestKey: 'Other' }))
})

it('stays when the lead chooses so while the other room is looked up', async () => {
  const late = held()
  const user = await openWithOffer(() => late.promise)
  await user.click(screen.getByRole('button', { name: 'Stay in my room' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  await act(async () => late.resolve([200, entry('Other')]))
  expect(savedGuest()).toMatchObject({ guestKey: 'Lead' })
})
