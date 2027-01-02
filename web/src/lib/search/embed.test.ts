import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Answer, Ask } from './embed.worker'

/** Stands in for the worker, which needs the model. */
class FakeWorker {
  static all: FakeWorker[] = []
  onmessage?: (event: { data: Answer }) => void
  onerror?: () => void
  asked: Ask[] = []
  terminate = vi.fn()
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(ask: Ask) {
    this.asked.push(ask)
  }
}

let embed: typeof import('./embed').embed

beforeEach(async () => {
  vi.useFakeTimers()
  FakeWorker.all = []
  vi.stubGlobal('Worker', FakeWorker)
  vi.resetModules()
  ;({ embed } = await import('./embed'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('starts one worker at the first call, and matches answers to questions', async () => {
  expect(FakeWorker.all).toHaveLength(0)
  const first = embed(['a'])
  const second = embed(['b'])
  expect(FakeWorker.all).toHaveLength(1)
  const [worker] = FakeWorker.all
  const [a, b] = worker.asked
  worker.onmessage!({ data: { id: b.id, vectors: [[2]] } })
  worker.onmessage!({ data: { id: a.id, vectors: [[1]] } })
  expect(await first).toEqual([[1]])
  expect(await second).toEqual([[2]])
})

it.each(['answer', 'crash'])('fails every open call, then rests before a new try: %s', async (how) => {
  const calls = [embed(['a']), embed(['b'])]
  const [worker] = FakeWorker.all
  if (how === 'answer') worker.onmessage!({ data: { failed: 'offline' } })
  else worker.onerror!()
  for (const call of calls) await expect(call).rejects.toThrow()
  expect(worker.terminate).toHaveBeenCalled()

  await expect(embed(['a'])).rejects.toThrow()
  expect(FakeWorker.all).toHaveLength(1)
  vi.advanceTimersByTime(60_000)
  void embed(['a'])
  expect(FakeWorker.all).toHaveLength(2)
})

it('fails when nothing comes from the worker for a minute, and then tries a new one', async () => {
  const calls = [embed(['a'])]
  const [worker] = FakeWorker.all
  const failed = vi.fn()
  calls[0].catch(failed)
  await vi.advanceTimersByTimeAsync(40_000)
  calls.push(embed(['b'])) // more typing does not keep a stalled download alive
  calls[1].catch(failed)
  await vi.advanceTimersByTimeAsync(19_999)
  expect(failed).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(failed).toHaveBeenCalledTimes(2)
  expect(worker.terminate).toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(60_000)
  void embed(['a'])
  expect(FakeWorker.all).toHaveLength(2)
})

it('lets a slow download go on for as long as more of it arrives', async () => {
  const call = embed(['a'])
  const [worker] = FakeWorker.all
  for (let minute = 0; minute < 10; minute++) {
    await vi.advanceTimersByTimeAsync(59_000)
    worker.onmessage!({ data: 'working' })
  }
  worker.onmessage!({ data: { id: worker.asked[0].id, vectors: [[1]] } })
  expect(await call).toEqual([[1]])
  // Nothing is asked, so silence is fine.
  await vi.advanceTimersByTimeAsync(600_000)
  expect(worker.terminate).not.toHaveBeenCalled()
  // The time before the question does not count.
  const next = embed(['b'])
  await vi.advanceTimersByTimeAsync(59_000)
  worker.onmessage!({ data: { id: worker.asked[1].id, vectors: [[2]] } })
  expect(await next).toEqual([[2]])
})

it('rejects when the browser has no workers', async () => {
  vi.stubGlobal('Worker', undefined)
  await expect(embed(['a'])).rejects.toThrow()
})
