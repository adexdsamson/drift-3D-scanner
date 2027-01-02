import { expect, it, vi } from 'vitest'
import { watchedFetch } from './watchedFetch'

it('tells of each part that arrives, and gives the same answer', async () => {
  let send!: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>
  const body = new ReadableStream<Uint8Array<ArrayBuffer>>({ start: (controller) => void (send = controller) })
  const headers = { 'content-type': 'application/wasm', 'content-length': '3' }
  const plain = vi.fn(async () => new Response(body, { status: 200, headers }))
  const arrived = vi.fn()

  const response = await watchedFetch(plain, arrived)('/model', { method: 'GET' })
  expect(plain).toHaveBeenCalledWith('/model', { method: 'GET' })
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/wasm')
  expect(response.headers.get('content-length')).toBe('3')

  const before = arrived.mock.calls.length
  const reader = response.body!.getReader()
  send.enqueue(new Uint8Array([1, 2]))
  expect((await reader.read()).value).toEqual(new Uint8Array([1, 2]))
  expect(arrived).toHaveBeenCalledTimes(before + 1)
  send.enqueue(new Uint8Array([3]))
  send.close()
  expect((await reader.read()).value).toEqual(new Uint8Array([3]))
  expect((await reader.read()).done).toBe(true)
  expect(arrived).toHaveBeenCalledTimes(before + 2)
})

it('passes on an answer without a body, and a failure', async () => {
  const empty = new Response(null, { status: 204 })
  expect(await watchedFetch(async () => empty, vi.fn())('/x')).toBe(empty)
  const offline = () => Promise.reject(new TypeError('offline'))
  await expect(watchedFetch(offline, vi.fn())('/x')).rejects.toThrow('offline')
})
