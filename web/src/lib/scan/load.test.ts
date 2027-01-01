import { afterEach, expect, it, vi } from 'vitest'
import { loadScan } from './load'

type Point = [number, number, number]

const POINTS: Point[] = [
  [600000.001, 5100000.002, 300],
  [600010.004, 5100010.002, 310],
]

function serve(...parts: BlobPart[]) {
  vi.stubGlobal('fetch', async () => new Response(new Blob(parts)))
}

function header(format: string, count: number, properties: string[], newline = '\n') {
  const lines = ['ply', `format ${format} 1.0`, 'comment test', `element vertex ${count}`]
  return [...lines, ...properties.map((p) => `property ${p}`), 'end_header', ''].join(newline)
}

const XYZ = ['double x', 'double y', 'double z']
const RGB = ['uchar red', 'uchar green', 'uchar blue']

function fileX(scan: Awaited<ReturnType<typeof loadScan>>, point: number) {
  return scan.positions[point * 3] + scan.offset[0]
}

afterEach(() => vi.unstubAllGlobals())

it('reads binary doubles without losing millimetres', async () => {
  serve(header('binary_little_endian', 2, XYZ), new Float64Array(POINTS.flat()))
  const scan = await loadScan('/scan.ply')
  expect(scan.count).toBe(2)
  expect(scan.colors).toBeUndefined()
  expect(fileX(scan, 0)).toBeCloseTo(600000.001, 4)
  expect(scan.positions[3] - scan.positions[0]).toBeCloseTo(10.003, 4)
})

it('reads colour and skips other properties, whatever their order', async () => {
  const stride = 4 + 24 + 3
  const body = new DataView(new ArrayBuffer(stride * 2))
  POINTS.forEach((point, i) => {
    body.setFloat32(i * stride, 0.5, true)
    point.forEach((v, axis) => body.setFloat64(i * stride + 4 + axis * 8, v, true))
    ;[10 + i, 20 + i, 30 + i].forEach((v, c) => body.setUint8(i * stride + 28 + c, v))
  })
  serve(header('binary_little_endian', 2, ['float intensity', ...XYZ, ...RGB]), body)
  const scan = await loadScan('/scan.ply')
  expect([...scan.colors!]).toEqual([10, 20, 30, 11, 21, 31])
  expect(fileX(scan, 1)).toBeCloseTo(600010.004, 4)
})

it('reads ascii with Windows line endings and ignores the faces', async () => {
  const rows = POINTS.map((p, i) => [...p, 1, 2, 3 + i].join(' ')).join('\r\n')
  const head = header('ascii', 2, [...XYZ, ...RGB], '\r\n').replace(
    'end_header',
    'element face 1\r\nproperty list uchar int vertex_indices\r\nend_header',
  )
  serve(head, rows, '\r\n3 0 1 0\r\n')
  const scan = await loadScan('/scan.ply')
  expect(scan.count).toBe(2)
  expect([...scan.colors!]).toEqual([1, 2, 3, 1, 2, 4])
  expect(fileX(scan, 1)).toBeCloseTo(600010.004, 4)
})

it.each([
  ['16-bit', 'ushort', [0, 32896, 65535]],
  ['8-bit values in a 16-bit field', 'ushort', [0, 128, 255]],
  ['0 to 1', 'float', [0, 0.5, 1]],
])('turns %s colour into bytes', async (_, type, [low, half, high]) => {
  const rgb = ['red', 'green', 'blue'].map((name) => `${type} ${name}`)
  serve(header('ascii', 2, [...XYZ, ...rgb]), `1 2 3 ${low} ${half} ${high}\n4 5 6 0 0 0\n`)
  expect([...(await loadScan('/scan.ply')).colors!]).toEqual([0, 128, 255, 0, 0, 0])

  const size = type === 'ushort' ? 2 : 4
  const body = new DataView(new ArrayBuffer(24 + 3 * size))
  ;[low, half, high].forEach((v, c) =>
    size === 2 ? body.setUint16(24 + c * 2, v, true) : body.setFloat32(24 + c * 4, v, true),
  )
  serve(header('binary_little_endian', 1, [...XYZ, ...rgb]), body)
  expect([...(await loadScan('/scan.ply')).colors!]).toEqual([0, 128, 255])
})

it('drops points with bad coordinates, and their colours', async () => {
  const rows = ['nan 2 3 9 9 9', '1 2 3 10 11 12', '4 oops 6 9 9 9', '7 8 inf 9 9 9', '5 6 7 20 21 22']
  serve(header('ascii', 5, [...XYZ, ...RGB]), rows.join('\n'))
  const scan = await loadScan('/scan.ply')
  expect(scan.count).toBe(2)
  expect(scan.offset).toEqual([3, 4, 5])
  expect([...scan.positions]).toEqual([-2, -2, -2, 2, 2, 2])
  expect([...scan.colors!]).toEqual([10, 11, 12, 20, 21, 22])
})

it('drops NaN and Infinity from binary files', async () => {
  const values = [1, 2, 3, NaN, 0, 0, 0, Infinity, 0, 0, 0, -Infinity, 5, 6, 7]
  serve(header('binary_little_endian', 5, XYZ), new Float64Array(values))
  const scan = await loadScan('/scan.ply')
  expect(scan.count).toBe(2)
  expect([...scan.positions]).toEqual([-2, -2, -2, 2, 2, 2])
})

it.each([
  ['only bad points', [header('ascii', 1, XYZ), 'nan nan nan\n'], /no usable points/],
  ['a web page', ['<!doctype html>'], /not a PLY/],
  ['big-endian data', [header('binary_big_endian', 1, XYZ), new Float64Array(3)], /binary_big_endian/],
  ['no z', [header('ascii', 1, ['double x', 'double y']), '1 2\n'], /x, y and z/],
  ['a short binary file', [header('binary_little_endian', 2, XYZ), new Float64Array(3)], /ends early/],
  ['a short ascii file', [header('ascii', 2, XYZ), '1 2 3\n'], /ends early/],
])('refuses %s', async (_, parts, message) => {
  serve(...(parts as BlobPart[]))
  await expect(loadScan('/scan.ply')).rejects.toThrow(message)
})

it('reports a failed download', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
  await expect(loadScan('/scan.ply')).rejects.toThrow('404')
})
