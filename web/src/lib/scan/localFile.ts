import type { Scan } from '@/types/scan'
import type { Answer } from './localFile.worker'
import { NO_READER, ScanError, UNREADABLE } from './scanError'

export { ScanError }

const MAX_BYTES = 500_000_000

/**
 * Open a LAS or LAZ file from this computer. It is read in a worker, so the page keeps working,
 * and it is sent nowhere. Throws a ScanError, or the signal's reason if that stops it.
 */
export async function openLocalScan(file: File, signal?: AbortSignal): Promise<Scan> {
  signal?.throwIfAborted()
  if (file.size > MAX_BYTES) {
    throw new ScanError('That file is over 500 MB. Choose a smaller one.')
  }
  const worker = new Worker(new URL('./localFile.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Scan>((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      // The worker catches what goes wrong in a file, so this means that it did not start.
      worker.onerror = () => reject(new ScanError(NO_READER))
      worker.onmessageerror = () => reject(new ScanError(UNREADABLE))
      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        if ('scan' in data) resolve(data.scan)
        else reject(new ScanError(data.problem))
      }
      worker.postMessage(file)
    })
  } finally {
    worker.terminate()
  }
}
