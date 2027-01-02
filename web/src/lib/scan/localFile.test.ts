import '@vitest/web-worker'
import { readFile } from 'node:fs/promises'
import { LAZRsLoader } from '@loaders.gl/las'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
const NO_READER = 'Couldn’t load the file reader. Check your connection, then try again.'
const CRASHED =
  'Couldn’t read this file. It may be damaged, or too large for this browser’s memory. Choose another.'
const UNREADABLE = 'Couldn’t read this file. It may be damaged. Choose another.'

// Node can't fetch the decoder from the disk, which a browser gets from our own site.
beforeEach(() => {
  vi.stubGlobal('fetch', async (url: URL) => {
    return new Response(await readFile(url), { headers: { 'Content-Type': 'application/wasm' } })
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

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
    CRASHED,
  ],
  [
    'a LAS file that claims 4 billion points',
    () => changed('las-1.2.las', (header) => header.setUint32(107, 0xffffffff, true)),
    UNREADABLE,
  ],
  [
    'a LAZ file that claims 10^19 points',
    () => changed('laz-1.4.laz', (header) => header.setBigUint64(247, 10n ** 19n, true)),
    CRASHED,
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
    CRASHED,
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

it('opens a LAS 1.4 file that has only the old 32-bit count', async () => {
  const file = await changed('laz-1.4.laz', (header) => {
    header.setBigUint64(247, 0n, true)
    header.setUint32(107, 300, true)
  })
  expect((await openLocalScan(file)).count).toBe(300)
})

it('opens a LAS 1.4 file that has only the 64-bit count', async () => {
  const file = await changed('laz-1.4.laz', (header) => header.setUint32(107, 0, true))
  expect((await openLocalScan(file)).count).toBe(300)
})

it('opens a file with 1,500 bytes of its own in each point', async () => {
  const old = await bytesOf('las-1.2.las')
  const header = new DataView(copy(old))
  const [start, size] = [header.getUint32(96, true), header.getUint16(105, true)]
  header.setUint16(105, size + 1500, true)
  const bytes = new Uint8Array(start + 300 * (size + 1500))
  bytes.set(new Uint8Array(header.buffer, 0, start))
  for (let i = 0; i < 300; i++) {
    bytes.set(old.subarray(start + i * size, start + (i + 1) * size), start + i * (size + 1500))
  }
  const scan = await openLocalScan(new File([bytes], 'extra.las'))
  expect(scan.count).toBe(300)
  expect(scan.positions[0] + scan.offset[0]).toBeCloseTo(600000.123, 4)
})

it.each([
  'Failed to open file: unreachable',
  'Failed to close file: attempted to take ownership of Rust value while it was borrowed',
])('says that a crash of the decoder can be damage or memory: %s', async (text) => {
  vi.spyOn(LAZRsLoader, 'parse').mockRejectedValue(new Error(text))
  await expect(readLas(await fixture('laz-1.4.laz'))).rejects.toThrow(new ScanError(CRASHED))
})

it('has a message for a LAZ file that is hardly longer than its header', async () => {
  const file = await changed('las-1.2.las', (header) => header.setUint8(104, 3 | 128))
  await expect(readLas(file.slice(0, 300))).rejects.toThrow(ScanError)
})

describe('does not call a good file damaged when', () => {
  const reading = async () => readLas(await fixture('laz-1.4.laz'))

  it('the browser has no memory left', async () => {
    vi.spyOn(LAZRsLoader, 'parse').mockRejectedValue(
      new Error('Failed to read data: Array buffer allocation failed'),
    )
    await expect(reading()).rejects.toThrow(/too little memory/)
  })

  it.each([
    ['could not be downloaded', new TypeError('Failed to fetch')],
    ['was a web page', new WebAssembly.CompileError('expected magic word')],
  ])('the decoder %s', async (_, error) => {
    vi.spyOn(LAZRsLoader, 'parse').mockRejectedValue(error)
    await expect(reading()).rejects.toThrow(new ScanError(NO_READER))
  })

  it('the browser can’t get it from the disk', async () => {
    const file = await fixture('laz-1.4.laz')
    file.arrayBuffer = () => Promise.reject(new DOMException('', 'NotReadableError'))
    await expect(readLas(file)).rejects.toThrow(/Couldn’t get this file from your computer/)
  })

  it('it is a COPC file, whose blocks the decoder can’t follow', async () => {
    const file = await changed('laz-1.4.laz', (header) => header.setUint32(377, 0x636f7063))
    await expect(readLas(file)).rejects.toThrow(/This COPC file is not supported/)
  })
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

it.each([
  ['onerror', NO_READER],
  ['onmessageerror', UNREADABLE],
] as const)('gives a message on %s of the worker', async (event, message) => {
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
  await expect(openLocalScan(await fixture('las-1.2.las'))).rejects.toThrow(new ScanError(message))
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
