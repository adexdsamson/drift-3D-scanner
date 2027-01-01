import { env, pipeline } from '@huggingface/transformers'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

export type Ask = { id: number; texts: string[] }
export type Answer = { id: number; vectors: number[][] } | { failed: string }

/** 23 MB, from huggingface.co. The browser keeps it. The revision pins the exact files. */
const MODEL = 'Xenova/all-MiniLM-L6-v2'
const REVISION = '751bff37182d3f1213fa05d7196b954e230abad9'
const BATCH = 16

env.allowLocalModels = false
// From our own site. Without this, the program that runs the model comes from a public CDN.
env.backends.onnx.wasm!.wasmPaths = { wasm: wasmUrl }

const model = pipeline('feature-extraction', MODEL, {
  revision: REVISION,
  dtype: 'q8',
  device: 'wasm',
})
model.catch(() => {}) // each question reports it

const known = new Map<string, number[]>()

async function embed(texts: string[]) {
  const extract = await model
  const fresh = [...new Set(texts)].filter((text) => !known.has(text))
  for (let i = 0; i < fresh.length; i += BATCH) {
    const batch = fresh.slice(i, i + BATCH)
    const vectors = await extract(batch, { pooling: 'mean', normalize: true })
    const rows = vectors.tolist() as number[][]
    batch.forEach((text, row) => known.set(text, rows[row]))
  }
  return texts.map((text) => known.get(text)!)
}

// One at a time, so that a question finds what the one before it worked out.
let last: Promise<unknown> = Promise.resolve()

self.onmessage = ({ data: { id, texts } }: MessageEvent<Ask>) => {
  last = last.then(async () => {
    try {
      self.postMessage({ id, vectors: await embed(texts) } satisfies Answer)
    } catch (error) {
      self.postMessage({ failed: String(error) } satisfies Answer)
    }
  })
}
