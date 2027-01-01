import type { Scan } from '@/types/scan'
import { readLas } from './readLas'
import { ScanError, UNREADABLE } from './scanError'

export type Answer = { scan: Scan } | { problem: string }

/** Reads one file, then `openLocalScan` stops it, which also gives its memory back. */
self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    const scan = await readLas(file)
    self.postMessage({ scan } satisfies Answer, { transfer: [scan.positions.buffer] })
  } catch (error) {
    const problem = error instanceof ScanError ? error.message : UNREADABLE
    self.postMessage({ problem } satisfies Answer)
  }
}
