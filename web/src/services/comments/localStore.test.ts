// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { NewComment } from '@/types/comment'
import { BACKUP_KEY, createLocalStore, damageTold, findDamage, STORAGE_KEY } from './localStore'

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

/** Three comments, with the second one damaged. Returns what is stored. */
async function damageOne() {
  const store = createLocalStore()
  for (const text of ['one', 'two', 'three']) await store.add(input(text))
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
  delete saved.comments[1].camera
  const raw = JSON.stringify(saved)
  localStorage.setItem(STORAGE_KEY, raw)
  return raw
}

it('keeps the good comments when one is damaged, and a copy of everything', async () => {
  const raw = await damageOne()
  const store = createLocalStore()
  expect((await store.list()).map((c) => c.text)).toEqual(['one', 'three'])
  expect(localStorage.getItem(STORAGE_KEY)).toBe(raw) // Reading changes nothing.

  expect(await store.add(input('four'))).toMatchObject({ number: 4 })
  expect((await store.list()).map((c) => c.text)).toEqual(['one', 'three', 'four'])
  expect(localStorage.getItem(BACKUP_KEY)).toBe(raw)

  await store.add(input('five'))
  expect(localStorage.getItem(BACKUP_KEY)).toBe(raw)
})

it('does not give the number of a damaged comment to a new one', async () => {
  await damageOne()
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
  const comments = [saved.comments[0], saved.comments[1]]
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ comments }))
  expect(await createLocalStore().add(input())).toMatchObject({ number: 3 })
})

it.each(['{not json', 'null', '{"next":2,"comments":[{"id":"x"}]}'])(
  'copies what it can not read before the first change: %s',
  async (stored) => {
    localStorage.setItem(STORAGE_KEY, stored)
    await createLocalStore().add(input())
    expect(localStorage.getItem(BACKUP_KEY)).toBe(stored)
  },
)

it('keeps the copy of earlier damage too', async () => {
  for (const stored of ['{first', '{second', '{second']) {
    localStorage.setItem(STORAGE_KEY, stored)
    await createLocalStore().add(input())
  }
  expect(localStorage.getItem(BACKUP_KEY)).toBe('{first')
  expect(localStorage.getItem(`${BACKUP_KEY}.2`)).toBe('{second')
  expect(localStorage).toHaveLength(3)
})

it('does not overwrite damaged comments that it can not copy', async () => {
  const raw = await damageOne()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  await expect(createLocalStore().add(input())).rejects.toThrow()
  expect(localStorage.getItem(STORAGE_KEY)).toBe(raw)
})

it('makes no copy when nothing is damaged', async () => {
  await createLocalStore().add(input())
  await createLocalStore().add(input())
  expect(localStorage).toHaveLength(1)
})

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

it('says where the copy of damaged comments is, until the person has been told', async () => {
  expect(findDamage()).toBeNull()
  const raw = await damageOne()
  expect(findDamage()).toBe(BACKUP_KEY)
  expect(localStorage.getItem(BACKUP_KEY)).toBe(raw)
  await createLocalStore().add(input('four'))
  expect(findDamage()).toBe(BACKUP_KEY) // The list is whole again, but the copy is still news.
  damageTold(BACKUP_KEY)
  expect(findDamage()).toBeNull()

  localStorage.setItem(STORAGE_KEY, '{second')
  expect(findDamage()).toBe(`${BACKUP_KEY}.2`)
})

it('says that damaged comments are where they were when there is no room for a copy', async () => {
  const raw = await damageOne()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  expect(findDamage()).toBe(STORAGE_KEY)
  expect(() => damageTold(STORAGE_KEY)).not.toThrow()
  expect(localStorage.getItem(STORAGE_KEY)).toBe(raw)
})

it('finds no damage when storage is switched off', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('off', 'SecurityError')
  })
  expect(findDamage()).toBeNull()
})
