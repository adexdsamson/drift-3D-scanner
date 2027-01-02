// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CommentPanel } from '@/components/layouts/CommentPanel/CommentPanel'
import { Toaster } from '@/hooks/useToaster'
import { fakeServer } from '@/lib/axiosInstance/fakeServer'
import { useViewer } from '@/store/viewerSlice'
import type { Comment } from '@/types/comment'
import type { Session } from '@/types/session'
import { createApiStore } from './apiStore'
import { CommentStoreContext } from './hooks'

const comment: Comment = {
  id: 'c1',
  number: 1,
  point: [0, 0, 0],
  camera: { position: [1, 1, 1], target: [0, 0, 0] },
  text: 'Loose rock',
  status: 'open',
  authorId: 'me',
  authorName: 'Basalt 123',
  createdAt: '2026-10-01T09:00:00Z',
  replies: [],
}
const spot = { point: comment.point, camera: comment.camera }

let token: string
let session: Session & { renew: ReturnType<typeof vi.fn<() => Promise<string>>> }

beforeEach(() => {
  token = 'old'
  session = {
    token: async () => token,
    renew: vi.fn(async () => (token = 'new')),
    role: 'Lead',
    guest: 'me',
  }
  useViewer.setState(useViewer.getInitialState(), true)
})
afterEach(cleanup)

function open() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CommentStoreContext value={createApiStore(session)}>
        <CommentPanel />
        <Toaster />
      </CommentStoreContext>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

it('renews once on 401 and retries', async () => {
  const server = fakeServer((call) => (call.token === 'new' ? [200, comment] : [401]))
  const added = await createApiStore(session).add({ ...spot, text: ' Loose rock ' })
  expect(added).toEqual(comment)
  expect(session.renew).toHaveBeenCalledTimes(1)
  expect(server.calls.map((call) => call.token)).toEqual(['old', 'new'])
  expect(server.calls[1]).toMatchObject({
    method: 'POST',
    url: '/api/comments',
    body: { ...spot, text: 'Loose rock' },
  })
})

it('gives up after one renewal', async () => {
  const server = fakeServer(() => [401])
  await expect(createApiStore(session).list()).rejects.toMatchObject({ response: { status: 401 } })
  expect(session.renew).toHaveBeenCalledTimes(1)
  expect(server.calls).toHaveLength(2)
})

it('uses a token that another call has renewed by now', async () => {
  fakeServer((call) => {
    if (call.token === 'new') return [200, []]
    token = 'new' // as if someone else got a 401 first
    return [401]
  })
  await createApiStore(session).list()
  expect(session.renew).not.toHaveBeenCalled()
})

it.each([
  ['server error', () => [500] as [number]],
  ['no connection', () => null],
  ['a token that stays bad', () => [401] as [number]],
])('keeps draft text when add fails: %s', async (_, failure) => {
  fakeServer((call) => (call.method === 'GET' ? [200, []] : failure()))
  const user = open()
  act(() => useViewer.getState().startDraft(spot))
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment' })
  await user.type(box, 'Loose rock')
  await user.click(screen.getByRole('button', { name: 'Post comment' }))
  expect(await screen.findByText('Couldn’t post. Your text is still here. Try again.')).toBeTruthy()
  expect(box.value).toBe('Loose rock')
  expect(useViewer.getState().draft).toEqual(spot)
})

it('refetches the list on 404 on update', async () => {
  let deleted = false
  const server = fakeServer((call) => {
    if (call.method === 'GET') return [200, deleted ? [] : [comment]]
    deleted = true
    return [404]
  })
  const user = open()
  await user.click(await screen.findByRole('button', { name: 'Resolve' }))
  expect(await screen.findByText('No comments yet')).toBeTruthy()
  expect(server.count('GET', '/api/comments')).toBe(2)
  expect(server.calls[1]).toMatchObject({ method: 'PATCH', body: { status: 'resolved' } })
  expect(screen.getByRole('status').textContent).toBe(
    'This comment was already deleted. The list is up to date.',
  )
})

it('says what each refusal means', async () => {
  const store = createApiStore(session)
  const asks = {
    add: () => createApiStore(session).add({ ...spot, text: 'x' }),
    reply: () => createApiStore(session).reply('c1', 'x'),
    remove: () => createApiStore(session).remove('c1'),
  }
  const reasonOf = async (ask: () => Promise<unknown>, status: number) => {
    fakeServer(() => [status])
    return ask().then(
      () => 'done',
      (error) => error.reason ?? error.message,
    )
  }
  expect(await reasonOf(asks.add, 409)).toBe('full')
  expect(await reasonOf(asks.reply, 409)).toBe('fullReplies')
  expect(await reasonOf(asks.remove, 404)).toBe('gone')
  expect(await reasonOf(asks.add, 429)).toBe('busy')
  expect(await reasonOf(asks.add, 403)).toBe('refused')
  // The room is gone, not a comment.
  expect(await reasonOf(asks.add, 404)).toBe('Refused')
  await expect(store.add({ ...spot, text: '  ' })).rejects.toMatchObject({ reason: 'empty' })
})

it('asks for a new token when the list is 404, to find out if the room has closed', async () => {
  fakeServer(() => [404])
  session.renew.mockRejectedValue(new Error('closed'))
  await expect(createApiStore(session).list()).rejects.toThrow('closed')
})

it('does not replace text that is being typed when the comment changes', async () => {
  let text = comment.text
  fakeServer(() => [200, [{ ...comment, text }]])
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <CommentStoreContext value={createApiStore(session)}>
        <CommentPanel />
      </CommentStoreContext>
    </QueryClientProvider>,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Edit' }))
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit comment' })
  await user.type(box, ' in the roof')
  text = 'Changed by someone else'
  await act(() => client.invalidateQueries())
  await waitFor(() =>
    expect(client.getQueryData(['comments', 'browser'])).toMatchObject([{ text }]),
  )
  expect(box.value).toBe('Loose rock in the roof')
})

it.each(['comment', 'reply'])('posts a %s once when its answer was lost', async (kind) => {
  const made = new Map<unknown, unknown>()
  const server = fakeServer((call) => {
    if (call.method === 'GET') return [200, [comment]]
    const { requestId } = call.body as { requestId: string }
    const isNew = !made.has(requestId)
    if (isNew) made.set(requestId, { ...comment, id: 'c2', number: 2, text: 'Barred down' })
    return isNew ? null : [200, made.get(requestId)]
  })
  const user = open()
  if (kind === 'comment') act(() => useViewer.getState().startDraft(spot))
  else await user.click(await screen.findByRole('button', { name: 'Reply' }))
  await user.type(screen.getByRole('textbox'), 'Barred down')
  await user.click(screen.getByRole('button', { name: `Post ${kind}` }))
  await screen.findByText('Couldn’t post. Your text is still here. Try again.')
  await user.click(screen.getByRole('button', { name: `Post ${kind}` }))
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  expect(made.size).toBe(1)
  expect([...made.keys()][0]).toMatch(/^[0-9a-f-]{36}$/)
  expect(server.calls.filter(({ method }) => method === 'POST')).toHaveLength(2)
})

it('does not show a comment twice when its first answer was lost', async () => {
  const posted = { ...comment, id: 'c2', number: 2, text: 'Barred down' }
  let posts = 0
  fakeServer(({ method }) => {
    if (method === 'GET') return [200, posts ? [comment, posted] : [comment]]
    return posts++ ? [200, posted] : null
  })
  const user = open()
  act(() => useViewer.getState().startDraft(spot))
  await user.type(screen.getByRole('textbox'), 'Barred down')
  await user.click(screen.getByRole('button', { name: 'Post comment' }))
  await screen.findByRole('article', { name: /^Comment 2/ })
  await user.click(screen.getByRole('button', { name: 'Post comment' }))
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  expect(screen.getAllByRole('article')).toHaveLength(2)
})

it('shows each change at once, also when the list does not come back', async () => {
  let listed = false
  const answers: Record<string, unknown> = {
    'POST /api/comments': { ...comment, id: 'c2', number: 2, text: 'Seepage' },
    'POST /api/comments/c1/replies': { ...comment, id: 'r1', text: 'Barred down' },
    'PATCH /api/comments/c1': { ...comment, text: 'Loose slab' },
  }
  fakeServer(({ method, url }) => {
    if (method === 'DELETE') return [204]
    if (method !== 'GET') return [200, answers[`${method} ${url}`]]
    if (listed) return new Promise(() => {})
    listed = true
    return [200, [comment]]
  })
  const user = open()
  const row = await screen.findByRole('article')
  act(() => useViewer.getState().startDraft(spot))
  await user.type(screen.getByRole('textbox'), 'Seepage')
  await user.click(screen.getByRole('button', { name: 'Post comment' }))
  const second = await screen.findByRole('article', { name: /^Comment 2/ })
  expect(second.textContent).toContain('Seepage')
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())

  await user.click(within(row).getByRole('button', { name: 'Reply' }))
  await user.type(screen.getByRole('textbox'), 'Barred down')
  await user.click(screen.getByRole('button', { name: 'Post reply' }))
  expect(await within(row).findByText('Barred down')).toBeTruthy()

  await user.click(within(row).getByRole('button', { name: 'Edit' }))
  await user.type(screen.getByRole('textbox'), '!')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await within(row).findByText('Loose slab')).toBeTruthy()

  await user.click(within(row).getByRole('button', { name: 'Delete' }))
  await user.click(screen.getByRole('button', { name: 'Delete comment' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(row.isConnected).toBe(false)
})
