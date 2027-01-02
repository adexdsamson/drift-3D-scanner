import type { Scan } from '@/types/scan'
import { dropUnset, recentre } from './recentre'

type Read = (view: DataView, at: number) => number
type Property = { name: string; size: number; read: Read; isByte: boolean }
type Header = { format: string; count: number; properties: Property[]; dataStart: number }
type Numbers = Float64Array | Uint8ClampedArray
type Points = { raw: Float64Array; colors?: Uint8Array }
/** With the colours as the file has them. */
type FilePoints = { raw: Float64Array; rgb?: Numbers }

const int8: [number, Read] = [1, (v, at) => v.getInt8(at)]
const uint8: [number, Read] = [1, (v, at) => v.getUint8(at)]
const int16: [number, Read] = [2, (v, at) => v.getInt16(at, true)]
const uint16: [number, Read] = [2, (v, at) => v.getUint16(at, true)]
const int32: [number, Read] = [4, (v, at) => v.getInt32(at, true)]
const uint32: [number, Read] = [4, (v, at) => v.getUint32(at, true)]
const float32: [number, Read] = [4, (v, at) => v.getFloat32(at, true)]
const float64: [number, Read] = [8, (v, at) => v.getFloat64(at, true)]

const TYPES = new Map<string, [number, Read]>(
  Object.entries({
    char: int8, int8, uchar: uint8, uint8,
    short: int16, int16, ushort: uint16, uint16,
    int: int32, int32, uint: uint32, uint32,
    float: float32, float32, double: float64, float64,
  }),
)

const MAX_HEADER_BYTES = 64 * 1024

function parseHeader(buffer: ArrayBuffer): Header {
  // latin1 gives one character per byte, so text positions are byte positions.
  const text = new TextDecoder('latin1').decode(
    new Uint8Array(buffer, 0, Math.min(buffer.byteLength, MAX_HEADER_BYTES)),
  )
  if (!/^ply\r?\n/.test(text)) throw new Error('This is not a PLY file.')
  const end = /\nend_header\r?\n/.exec(text)
  if (!end) throw new Error('The PLY header has no end_header line.')

  let format = ''
  let count = 0
  let element = ''
  const properties: Property[] = []
  for (const line of text.slice(0, end.index).split('\n')) {
    const [keyword, first, second] = line.trim().split(/\s+/)
    if (keyword === 'format') format = first
    if (keyword === 'element') {
      if (!element && first !== 'vertex') throw new Error('The first PLY element must be vertex.')
      element = first
      if (element === 'vertex') count = Number(second)
    }
    if (keyword === 'property' && element === 'vertex') {
      const type = TYPES.get(first)
      if (!type) throw new Error(`Unsupported vertex property type: ${first}.`)
      properties.push({ name: second, size: type[0], read: type[1], isByte: type === uint8 })
    }
  }
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('The PLY file has no points.')
  return { format, count, properties, dataStart: end.index + end[0].length }
}

/** Where x, y, z and, if the file has them, red, green, blue are. */
function findColumns(properties: Property[]) {
  const find = (names: string[]) => names.map((name) => properties.findIndex((p) => p.name === name))
  const xyz = find(['x', 'y', 'z'])
  if (xyz.includes(-1)) throw new Error('The PLY points need x, y and z.')
  const rgb = find(['red', 'green', 'blue'])
  return { xyz, rgb: rgb.includes(-1) ? undefined : rgb }
}

/** Bytes stay bytes, as they need the least memory. */
function roomForColour(count: number, rgb: number[] | undefined, properties: Property[]) {
  if (!rgb) return undefined
  return rgb.every((i) => properties[i].isByte)
    ? new Uint8ClampedArray(count * 3) // an ascii file can have 300 in a byte
    : new Float64Array(count * 3)
}

/** The type does not say the scale: some files have 8-bit values in a 16-bit field. */
function toBytes(rgb: Numbers): Uint8Array {
  if (rgb instanceof Uint8ClampedArray) return new Uint8Array(rgb.buffer)
  let largest = 0
  for (const value of rgb) if (value > largest && value < Infinity) largest = value
  const full = largest > 255 ? 65535 : largest > 1 ? 255 : 1
  const bytes = new Uint8Array(rgb.length)
  rgb.forEach((value, i) => {
    bytes[i] = Number.isFinite(value) ? Math.round(Math.max(0, Math.min(1, value / full)) * 255) : 0
  })
  return bytes
}

function parseBinary(buffer: ArrayBuffer, { count, properties, dataStart }: Header): FilePoints {
  const { xyz, rgb } = findColumns(properties)
  const starts: number[] = []
  let stride = 0
  for (const property of properties) {
    starts.push(stride)
    stride += property.size
  }
  if (buffer.byteLength < dataStart + stride * count) throw new Error('The PLY file ends early.')

  const view = new DataView(buffer, dataStart)
  const raw = new Float64Array(count * 3)
  const colors = roomForColour(count, rgb, properties)
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) {
      raw[i * 3 + c] = properties[xyz[c]].read(view, i * stride + starts[xyz[c]])
      if (colors) colors[i * 3 + c] = properties[rgb![c]].read(view, i * stride + starts[rgb![c]])
    }
  }
  return { raw, rgb: colors }
}

function parseAscii(buffer: ArrayBuffer, { count, properties, dataStart }: Header): FilePoints {
  const { xyz, rgb } = findColumns(properties)
  // A value and what ends it take two bytes or more. Only the last one can go without an end.
  if (count * properties.length * 2 - 1 > buffer.byteLength - dataStart) {
    throw new Error('The PLY file ends early.')
  }
  const lines = new TextDecoder().decode(new Uint8Array(buffer, dataStart)).split('\n')
  const raw = new Float64Array(count * 3)
  const colors = roomForColour(count, rgb, properties)
  let i = 0
  for (const line of lines) {
    if (i === count) break
    const text = line.trim()
    if (!text) continue
    const values = text.split(/\s+/)
    if (values.length < properties.length) break
    for (let c = 0; c < 3; c++) {
      raw[i * 3 + c] = Number(values[xyz[c]])
      if (colors) colors[i * 3 + c] = Number(values[rgb![c]])
    }
    i++
  }
  if (i < count) throw new Error('The PLY file ends early.')
  return { raw, rgb: colors }
}

/** Scanners write NaN for "no return". One bad value would spoil the centre and the view. */
function dropBadPoints({ raw, colors }: Points): Points {
  let kept = 0
  for (let i = 0; i < raw.length; i += 3) {
    if (![raw[i], raw[i + 1], raw[i + 2]].every(Number.isFinite)) continue
    raw.copyWithin(kept, i, i + 3)
    colors?.copyWithin(kept, i, i + 3)
    kept += 3
  }
  if (!kept) throw new Error('The PLY file has no usable points.')
  if (kept === raw.length) return { raw, colors }
  return { raw: raw.slice(0, kept), colors: colors?.slice(0, kept) }
}

function parsePly(buffer: ArrayBuffer): Points {
  const header = parseHeader(buffer)
  if (header.format !== 'binary_little_endian' && header.format !== 'ascii') {
    throw new Error(`Unsupported PLY format: ${header.format}.`)
  }
  const { raw, rgb } = header.format === 'ascii' ? parseAscii(buffer, header) : parseBinary(buffer, header)
  return { raw, colors: rgb && toBytes(rgb) }
}

/** How long to wait for more data, in milliseconds. */
const MAX_SILENCE = 30_000

export class StalledError extends Error {
  constructor() {
    super('The download stopped. Check your connection.')
  }
}

export type LoadOptions = {
  /** The bytes in the file, for when the server does not say. */
  size?: number
  onProgress?: (loaded: number, total?: number) => void
}

/** A slow download may take as long as it needs, but not one that gets no data. */
async function download(url: string, { size, onProgress }: LoadOptions): Promise<ArrayBuffer> {
  const stop = new AbortController()
  const startTimer = () => setTimeout(() => stop.abort(new StalledError()), MAX_SILENCE)
  let timer = startTimer()
  try {
    const response = await fetch(url, { signal: stop.signal })
    if (!response.ok || !response.body) {
      throw new Error(`The scan download failed (${response.status}).`)
    }
    // The length of a compressed file is not that of the data that comes out.
    const isCompressed = response.headers.has('content-encoding')
    const length = isCompressed ? 0 : Number(response.headers.get('content-length'))
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let loaded = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      clearTimeout(timer)
      timer = startTimer()
      chunks.push(value)
      loaded += value.length
      onProgress?.(loaded, length || size)
    }
    const bytes = new Uint8Array(loaded)
    let at = 0
    for (const chunk of chunks) {
      bytes.set(chunk, at)
      at += chunk.length
    }
    return bytes.buffer
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Load a PLY scan. Parsed here because three's PLYLoader stores Float32 before
 * anyone can recentre, which moves points at mine-grid coordinates by up to 25 cm.
 */
export async function loadScan(url: string, options: LoadOptions = {}): Promise<Scan> {
  const { raw, colors } = dropUnset(dropBadPoints(parsePly(await download(url, options))))
  return { ...recentre(raw), colors, count: raw.length / 3 }
}
