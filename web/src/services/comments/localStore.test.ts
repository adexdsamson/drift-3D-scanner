// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { NewComment } from '@/types/comment'
import { createLocalStore, STORAGE_KEY } from './localStore'

const input = (text = 'Seepage on the east wall'): NewComment => ({
  point: [600000.25, 5100000.5, 300.125],
  camera: { position: [600001, 5100002, 303], target: [600000, 5100000, 300] },
  text,
})

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

it('survives a reload', async () => {
  const added = await createLocalStore().add(input())
  await createLocalStore().reply(added.id, 'On it')
  const [comment, ...others] = await createLocalStore().list()
  expect(others).toEqual([])
  expect(comment).toMatchObject({ ...input(), id: added.id, number: 1, status: 'open' })
  expect(comment.replies).toMatchObject([{ text: 'On it' }])
})

it('rejects empty and 501-character text', async () => {
  const store = createLocalStore()
  const { id } = await store.add(input('a'.repeat(500)))
  for (const [text, message] of [
    ['', 'Write something before you post.'],
    [' \n ', 'Write something before you post.'],
    ['a'.repeat(501), 'Shorten this to 500 characters or fewer.'],
  ]) {
    await expect(store.add(input(text))).rejects.toThrow(message)
    await expect(store.update(id, { text })).rejects.toThrow(message)
    await expect(store.reply(id, text)).rejects.toThrow(message)
  }
  expect(await store.list()).toMatchObject([{ text: 'a'.repeat(500), replies: [] }])
})

it.each(['{not json', 'null', '[]', '{"next":2,"comments":[{"id":"x"}]}', '{"next":"2","comments":{}}'])(
  'starts empty when stored JSON is corrupt: %s',
  async (stored) => {
    localStorage.setItem(STORAGE_KEY, stored)
    const store = createLocalStore()
    expect(await store.list()).toEqual([])
    expect(await store.add(input())).toMatchObject({ number: 1 })
    expect(await store.list()).toHaveLength(1)
  },
)

it('never uses a number again, even the last one', async () => {
  const store = createLocalStore()
  await store.add(input('one'))
  const two = await store.add(input('two'))
  await store.remove(two.id)
  await createLocalStore().add(input('three'))
  expect((await store.list()).map((c) => [c.number, c.text])).toEqual([
    [1, 'one'],
    [3, 'three'],
  ])
})

it('never repeats a number when the saved next one is too low', async () => {
  const store = createLocalStore()
  await store.add(input())
  await store.add(input())
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...saved, next: 1 }))
  expect(await store.add(input())).toMatchObject({ number: 3 })
})

it('changes only what the patch names', async () => {
  const store = createLocalStore()
  const added = await store.add(input())
  expect(await store.update(added.id, { status: 'resolved' })).toEqual({ ...added, status: 'resolved' })
  await store.update(added.id, { text: '  Dry now ' })
  expect(await store.list()).toEqual([{ ...added, status: 'resolved', text: 'Dry now' }])
})

it('says when the comment was already deleted', async () => {
  const store = createLocalStore()
  const { id } = await store.add(input())
  await store.remove(id)
  for (const attempt of [store.remove(id), store.reply(id, 'Hi'), store.update(id, { status: 'open' })]) {
    await expect(attempt).rejects.toMatchObject({ reason: 'gone' })
  }
})

it('stops at 100 comments', async () => {
  const store = createLocalStore()
  for (let i = 0; i < 100; i++) await store.add(input())
  await expect(store.add(input())).rejects.toMatchObject({ reason: 'full' })
  expect(await store.list()).toHaveLength(100)
})

it('keeps what another tab added', async () => {
  const here = createLocalStore()
  const there = createLocalStore()
  await here.add(input('here'))
  await there.add(input('there'))
  await here.add(input('here again'))
  expect((await there.list()).map((c) => c.number)).toEqual([1, 2, 3])
})

it('rejects when the browser refuses to save', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  await expect(createLocalStore().add(input())).rejects.toThrow()
})
