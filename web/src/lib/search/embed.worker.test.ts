import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Ask } from './embed.worker'

const { env, pipeline } = vi.hoisted(() => ({
  env: { backends: { onnx: { wasm: {} } } } as unknown as { fetch: typeof fetch },
  pipeline: vi.fn(),
}))
vi.mock('@huggingface/transformers', () => ({ env, pipeline }))
vi.mock('onnxruntime-web/ort-wasm-simd-threaded.wasm?url', () => ({ default: 'runtime.wasm' }))

/** Stands in for the worker's own global. */
let worker: {
  fetch: typeof fetch
  postMessage: (answer: unknown) => void
  onmessage?: (event: { data: Ask }) => void
}
let said: unknown[]
let ready: (model: unknown) => void
let breakModel: (reason: Error) => void

/** Gives each text its length as its vector. */
const model = vi.fn(async (texts: string[]) => ({ tolist: () => texts.map((text) => [text.length]) }))
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(async () => {
  vi.useFakeTimers()
  said = []
  worker = { fetch: async () => new Response('part'), postMessage: (answer) => said.push(answer) }
  vi.stubGlobal('self', worker)
  model.mockClear()
  pipeline.mockReturnValue(
    new Promise((resolve, reject) => {
      ready = resolve
      breakModel = reject
    }),
  )
  vi.resetModules()
  await import('./embed.worker')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('says that it works while a download arrives, at most once a second', async () => {
  for (const download of [env.fetch, worker.fetch]) {
    said = []
    await vi.advanceTimersByTimeAsync(1000)
    await (await download('https://example.com/model')).text()
    expect(said).toEqual(['working'])
  }
})

it('says that it works when the model is ready, before the first texts are done', async () => {
  model.mockReturnValueOnce(new Promise(() => {}))
  worker.onmessage!({ data: { id: 1, texts: ['a'] } })
  await settle()
  expect(said).toEqual([])
  ready(model)
  await settle()
  expect(model).toHaveBeenCalledOnce()
  expect(said).toEqual(['working'])
})

it('says that it works after each slow batch, then answers', async () => {
  ready(model)
  await settle()
  said = []
  model.mockImplementation(async (texts) => {
    await new Promise((done) => setTimeout(done, 5000))
    return { tolist: () => texts.map((text) => [text.length]) }
  })
  const texts = Array.from({ length: 17 }, (_, i) => 'x'.repeat(i + 1))
  worker.onmessage!({ data: { id: 7, texts } })
  await vi.advanceTimersByTimeAsync(5000)
  expect(said).toEqual(['working'])
  await vi.advanceTimersByTimeAsync(5000)
  expect(said).toEqual(['working', 'working', { id: 7, vectors: texts.map((text) => [text.length]) }])
})

it('says so when the model can’t be loaded', async () => {
  breakModel(new Error('offline'))
  worker.onmessage!({ data: { id: 1, texts: ['a'] } })
  await settle()
  expect(said).toEqual([{ failed: 'Error: offline' }])
})
