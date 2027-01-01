import type { Answer, Ask } from './embed.worker'
import type { Embed } from './search'

/** After a failure, how long to wait before the model is asked for again. */
const REST = 60_000

type Waiting = { resolve: (vectors: number[][]) => void; reject: (reason: Error) => void }

let worker: Worker | null = null
let restsUntil = 0
let lastId = 0
const waiting = new Map<number, Waiting>()

function fail(reason: string) {
  worker?.terminate()
  worker = null
  restsUntil = Date.now() + REST
  waiting.forEach(({ reject }) => reject(new Error(reason)))
  waiting.clear()
}

function start() {
  const started = new Worker(new URL('./embed.worker.ts', import.meta.url), { type: 'module' })
  started.onerror = () => fail('The search worker stopped.')
  started.onmessageerror = () => fail('The search worker sent something unreadable.')
  started.onmessage = ({ data }: MessageEvent<Answer>) => {
    if ('failed' in data) return fail(data.failed)
    waiting.get(data.id)?.resolve(data.vectors)
    waiting.delete(data.id)
  }
  return started
}

/**
 * Runs the model in a worker in this browser, so no text is sent anywhere. The first call
 * downloads the model. Rejects if it can't be loaded or run.
 */
export const embed: Embed = (texts) =>
  new Promise((resolve, reject) => {
    if (Date.now() < restsUntil) return reject(new Error('The model failed a moment ago.'))
    const id = ++lastId
    waiting.set(id, { resolve, reject })
    try {
      worker ??= start()
      worker.postMessage({ id, texts } satisfies Ask)
    } catch (error) {
      fail(String(error)) // no workers in this browser
    }
  })
