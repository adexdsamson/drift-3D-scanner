import { LAZRsLoader } from '@loaders.gl/las'
import type { Scan } from '@/types/scan'
import { recentre } from './recentre'
import { ScanError, UNREADABLE } from './scanError'

const MAX_POINTS = 2_000_000
/** The size of the oldest LAS header. Version 1.4 has 375 bytes. */
const MIN_HEADER = 227
const HEADER_1_4 = 375
/** The bytes in one point, for formats 0 to 10. A file can add its own after them. */
const POINT_BYTES = [20, 28, 26, 34, 57, 63, 30, 36, 38, 59, 67]
/** The loader makes room for 100,000 points at a time. */
const MAX_EXTRA_BYTES = 1024
/** Further out than any map grid, and where the view can't work. */
const MAX_COORDINATE = 1e9

/** What to check before the whole file is read. The file can say anything. */
async function readHeader(file: Blob) {
  const header = new DataView(await file.slice(0, HEADER_1_4).arrayBuffer())
  if (header.byteLength < MIN_HEADER || header.getUint32(0) !== 0x4c415346 /* LASF */) {
    throw new ScanError('This isn’t a LAS or LAZ file. Choose another.')
  }
  const [major, minor] = [header.getUint8(24), header.getUint8(25)]
  if (major !== 1 || minor > 4) {
    throw new ScanError(`LAS ${major}.${minor} is not supported. Choose another file.`)
  }
  if (minor === 4 && header.byteLength < HEADER_1_4) throw new ScanError(UNREADABLE)

  const total = minor === 4 ? Number(header.getBigUint64(247, true)) : header.getUint32(107, true)
  if (!total) throw new ScanError('This file has no points. Choose another.')
  const format = header.getUint8(104)
  const isCompressed = format > 63
  const pointBytes = header.getUint16(105, true)
  const extra = pointBytes - POINT_BYTES[format & 63] // NaN for an unknown format
  // With empty points the decoder never gets to the end of a LAZ file.
  if (!(extra >= 0 && extra <= MAX_EXTRA_BYTES)) throw new ScanError(UNREADABLE)
  const end = header.getUint32(96, true) + total * pointBytes
  if (!isCompressed && end > file.size) throw new ScanError(UNREADABLE)
  return total
}

/** Keep at most `limit` points, spread evenly over the file, and none with bad coordinates. */
function thin(all: Float64Array, limit: number) {
  const count = all.length / 3
  const wanted = Math.min(count, limit)
  const kept = new Float64Array(wanted * 3)
  let length = 0
  for (let i = 0; i < wanted; i++) {
    const from = Math.floor((i * count) / wanted) * 3
    let good = true
    for (let axis = 0; axis < 3; axis++) {
      const value = all[from + axis]
      kept[length + axis] = value
      good &&= Math.abs(value) <= MAX_COORDINATE // false for NaN
    }
    if (good) length += 3
  }
  return kept.subarray(0, length)
}

/**
 * Read a LAS or LAZ file, up to version 1.4. It blocks while it decodes, so run it in a worker.
 * It leaves out the file's own colours, because the viewer colours by height.
 */
export async function readLas(file: Blob, maxPoints = MAX_POINTS): Promise<Scan> {
  const total = await readHeader(file)
  // The loader skips in whole steps: this gives it between one and two times `maxPoints`.
  const skip = Math.max(1, Math.floor(total / maxPoints))
  const mesh = await LAZRsLoader.parse(await file.arrayBuffer(), {
    las: { skip, fp64: true, colorDepth: 16 },
  })
  const points = thin(mesh.attributes.POSITION.value as Float64Array, maxPoints)
  if (!points.length) throw new ScanError(UNREADABLE)
  return { ...recentre(points), count: points.length / 3, total }
}
