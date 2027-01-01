import '@vitest/web-worker'
import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openLocalScan, ScanError } from './localFile'
import { readLas } from './readLas'

const bytesOf = (name: string) => readFile(new URL(`fixtures/${name}`, import.meta.url))
const copy = (bytes: Uint8Array) => Uint8Array.from(bytes).buffer

async function fixture(name: string) {
  return new File([copy(await bytesOf(name))], name)
}

/** A fixture with some of its header changed. */
async function changed(name: string, change: (header: DataView) => void) {
  const buffer = copy(await bytesOf(name))
  change(new DataView(buffer))
  return new File([buffer], name)
}

const NOT_A_SCAN = 'This isn’t a LAS or LAZ file. Choose another.'
const UNREADABLE = 'Couldn’t read this file. It may be damaged. Choose another.'

// Node can't fetch the decoder from the disk, which a browser gets from our own site.
beforeEach(() => {
  vi.stubGlobal('fetch', async (url: URL) => {
    return new Response(await readFile(url), { headers: { 'Content-Type': 'application/wasm' } })
  })
})
afterEach(() => vi.unstubAllGlobals())

it.each(['las-1.2.las', 'laz-1.4.laz'])('opens %s to the millimetre', async (name) => {
  const scan = await openLocalScan(await fixture(name))
  expect(scan.count).toBe(300)
  expect(scan.total).toBe(300)
  expect(scan.positions).toHaveLength(900)
  const first = [0, 1, 2].map((axis) => scan.positions[axis] + scan.offset[axis])
  expect(first[0]).toBeCloseTo(600000.123, 4)
  expect(first[1]).toBeCloseTo(5100000.457, 4)
  expect(first[2]).toBeCloseTo(300.789, 4)
})

it.each([
  ['noise', () => fixture('noise.las'), NOT_A_SCAN],
  ['an empty file', async () => new File([], 'empty.las'), NOT_A_SCAN],
  ['only the signature', async () => new File(['LASF'], 'short.las'), NOT_A_SCAN],
  [
    'a LAS file that ends early',
    async () => new File([(await fixture('las-1.2.las')).slice(0, 5000)], 'cut.las'),
    UNREADABLE,
  ],
  [
    'a LAZ file that ends early',
    async () => new File([(await fixture('laz-1.4.laz')).slice(0, 900)], 'cut.laz'),
    UNREADABLE,
  ],
  [
    'a LAS file that claims 4 billion points',
    () => changed('las-1.2.las', (header) => header.setUint32(107, 0xffffffff, true)),
    UNREADABLE,
  ],
  [
    'a LAZ file that claims 10^19 points',
    () => changed('laz-1.4.laz', (header) => header.setBigUint64(247, 10n ** 19n, true)),
    UNREADABLE,
  ],
  [
    'a LAZ file with empty points, which would never end',
    () =>
      changed('laz-1.4.laz', (header) => {
        header.setUint16(105, 0, true)
        header.setBigUint64(247, 10n ** 12n, true)
      }),
    UNREADABLE,
  ],
  [
    'a LAZ file with points a byte too short for their format',
    () => changed('laz-1.4.laz', (header) => header.setUint16(105, 35, true)),
    UNREADABLE,
  ],
  [
    'a LAZ file with enormous points',
    () => changed('laz-1.4.laz', (header) => header.setUint16(105, 65535, true)),
    UNREADABLE,
  ],
  [
    'a point format that does not exist',
    () => changed('las-1.2.las', (header) => header.setUint8(104, 11)),
    UNREADABLE,
  ],
  [
    'points too short for their format',
    () => changed('las-1.2.las', (header) => header.setUint16(105, 0, true)),
    UNREADABLE,
  ],
  [
    'a version that does not exist',
    () => changed('las-1.2.las', (header) => header.setUint8(25, 5)),
    'LAS 1.5 is not supported. Choose another file.',
  ],
  [
    'a file with no points',
    () => changed('las-1.2.las', (header) => header.setUint32(107, 0, true)),
    'This file has no points. Choose another.',
  ],
  [
    'coordinates that are not numbers',
    () => changed('las-1.2.las', (header) => header.setFloat64(131, NaN, true)),
    UNREADABLE,
  ],
  [
    'coordinates no map has',
    () => changed('las-1.2.las', (header) => header.setFloat64(131, 1e300, true)),
    UNREADABLE,
  ],
])('refuses %s', async (_, file, message) => {
  const error = await openLocalScan(await file()).catch((reason: unknown) => reason)
  expect(error).toBeInstanceOf(ScanError)
  expect((error as ScanError).message).toBe(message)
})

it('refuses a file over 500 MB before reading it', async () => {
  const worker = vi.fn()
  vi.stubGlobal('Worker', worker)
  const file = new File(['LASF'], 'huge.las')
  Object.defineProperty(file, 'size', { value: 500_000_001 })
  await expect(openLocalScan(file)).rejects.toThrow(
    new ScanError('That file is over 500 MB. Choose a smaller one.'),
  )
  expect(worker).not.toHaveBeenCalled()
})

it('stops the worker when it is cancelled', async () => {
  const terminate = vi.fn()
  vi.stubGlobal(
    'Worker',
    class {
      postMessage() {}
      terminate = terminate
    },
  )
  const controller = new AbortController()
  const opening = openLocalScan(await fixture('las-1.2.las'), controller.signal)
  controller.abort()
  await expect(opening).rejects.toThrow(expect.objectContaining({ name: 'AbortError' }))
  expect(terminate).toHaveBeenCalledOnce()
})

it.each(['onerror', 'onmessageerror'] as const)('gives a message on %s of the worker', async (event) => {
  vi.stubGlobal(
    'Worker',
    class {
      onerror?: () => void
      onmessageerror?: () => void
      postMessage() {
        this[event]!()
      }
      terminate() {}
    },
  )
  await expect(openLocalScan(await fixture('las-1.2.las'))).rejects.toThrow(new ScanError(UNREADABLE))
})

it.each([
  ['las-1.2.las', 299],
  ['las-1.2.las', 100],
  ['laz-1.4.laz', 70],
])('thins %s to %i points, from all over the scan', async (name, limit) => {
  const all = await readLas(new Blob([copy(await bytesOf(name))]))
  const scan = await readLas(new Blob([copy(await bytesOf(name))]), limit)
  expect(scan.count).toBe(limit)
  expect(scan.total).toBe(300)
  const east = (of: typeof scan, i: number) => of.positions[i * 3] + of.offset[0]
  expect(east(scan, 0)).toBeCloseTo(east(all, 0), 3)
  // The points are in order along 80 m, so the gaps show what was left out.
  for (let i = 1; i < limit; i++) expect(east(scan, i) - east(scan, i - 1)).toBeLessThan(160 / limit)
  expect(east(scan, limit - 1)).toBeGreaterThan(east(all, 299) - 160 / limit)
})
