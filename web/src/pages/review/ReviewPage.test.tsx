// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { stat } from 'node:fs/promises'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ViewerLayout } from '@/layouts/ViewerLayout'
import { loadScan, StalledError } from '@/lib/scan/load'
import { openLocalScan, ScanError } from '@/lib/scan/localFile'
import { createLocalStore } from '@/services/comments/localStore'
import { useViewer } from '@/store/viewerSlice'
import type { CameraPose, Scan, Vec3 } from '@/types/scan'
import { SAMPLE_BYTES } from '@/services/scan'
import { ReviewPage } from './ReviewPage'

const scanOf = (count: number, total = count): Scan => ({
  positions: new Float32Array([0, 0, 0]),
  offset: [0, 0, 0],
  count,
  total,
})
const camera: CameraPose = { position: [1, 1, 1], target: [0, 0, 0] }

let phone = false
/** Scans with this many points can't be drawn. */
let broken = 0
vi.mock('@/lib/scan/load', async (original) => ({
  ...(await original<object>()),
  loadScan: vi.fn(async () => scanOf(1)),
}))
vi.mock('@/lib/scan/localFile', async (original) => ({
  ...(await original<object>()),
  openLocalScan: vi.fn(),
}))
vi.mock('@/hooks/useIsPhone', () => ({ useIsPhone: () => phone }))
// jsdom has no WebGL. This shows what the page passes on.
vi.mock('@/components/layouts/ScanViewer/ScanView', () => ({
  ScanView: ({
    scan,
    onPick,
    insetBottom,
    children,
    ref,
  }: {
    scan: Scan
    insetBottom: number
    ref: React.Ref<HTMLDivElement>
    onPick?: (point: Vec3, camera: CameraPose) => void
    children: React.ReactNode
  }) => {
    if (scan.count === broken) throw new Error('Secret detail')
    return (
      <div ref={ref} tabIndex={-1} aria-label={`scan of ${scan.count}`} data-inset-bottom={insetBottom}>
        {onPick && <button onClick={() => onPick([0, 0, 0], camera)}>Pick</button>}
        {children}
      </div>
    )
  },
}))

const read = vi.mocked(openLocalScan)
const clean = useViewer.getState()
const file = new File(['x'], 'east drift.laz')
const pins = () => screen.queryAllByRole('button', { name: /^Comment 1, open/ })
const button = (name: string) => screen.getByRole('button', { name })

beforeEach(async () => {
  phone = false
  broken = 0
  localStorage.clear()
  useViewer.setState(clean, true)
  read.mockReset()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  await createLocalStore().add({ point: [0, 0, 0], camera, text: 'Loose rock' })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderPage() {
  const router = createMemoryRouter([
    { element: <ViewerLayout />, children: [{ index: true, element: <ReviewPage /> }] },
  ])
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

async function start() {
  const page = renderPage()
  await waitFor(() => expect(pins()).toHaveLength(1))
  const user = userEvent.setup()
  const choose = () => user.upload(screen.getByLabelText('LAS or LAZ file'), file)
  return { user, choose, unmount: page.unmount }
}

it('shows how much of the sample is there, and announces only that it loads', async () => {
  vi.mocked(loadScan).mockImplementationOnce((_, options) => {
    options!.onProgress!(8_400_000, 24_999_996)
    return new Promise(() => {})
  })
  renderPage()
  expect((await screen.findByText('Loading the scan, 8 of 25 MB')).ariaHidden).toBe('true')
  expect(screen.getByText('Loading the scan.').getAttribute('role')).toBe('status')
})

it('offers to try again at once when the download stops', async () => {
  const user = userEvent.setup()
  vi.mocked(loadScan).mockRejectedValueOnce(new StalledError())
  renderPage()
  expect((await screen.findByRole('alert')).textContent).toContain('The download stopped.')
  await user.click(button('Try again'))
  await waitFor(() => expect(pins()).toHaveLength(1))
})

it('knows the size of the sample', async () => {
  expect((await stat('public/sample.ply')).size).toBe(SAMPLE_BYTES)
})

it('gives the place of a new comment as x and y, as nobody knows where north is', async () => {
  const { user } = await start()
  await user.click(button('Pick'))
  expect(screen.getByText('x 0.00, y 0.00, height 0.00 m')).toBeTruthy()
})

it('shows a local file for viewing only, without the comments of the sample', async () => {
  const { user, choose } = await start()
  await user.click(button('Pick'))
  read.mockResolvedValue(scanOf(7))
  await choose()

  expect(await screen.findByLabelText('scan of 7')).toBeTruthy()
  expect(screen.getByText('east drift.laz')).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'CC BY 4.0' })).toBeNull()
  expect(pins()).toHaveLength(0)
  expect(screen.queryByRole('button', { name: 'Pick' })).toBeNull()
  expect(screen.queryByRole('complementary', { name: 'Comments' })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Comments/ })).toBeNull()

  await user.click(button('Back to the sample'))
  const credit = screen.getByRole('link', { name: 'UWB Measurements and 3D Model of a Mine Tunnel' })
  expect(credit.getAttribute('href')).toBe('https://zenodo.org/records/18835599')
  expect(screen.getByRole('link', { name: 'CC BY 4.0' })).toBeTruthy()
  expect(screen.getByLabelText('scan of 1')).toBeTruthy()
  expect(pins()).toHaveLength(1)
  expect(screen.getByRole('complementary', { name: 'Comments' })).toBeTruthy()
  expect(document.activeElement).toBe(button('Open file'))
})

it('keeps a comment that is being written while a local file is open, and posts it on the sample', async () => {
  const { user, choose } = await start()
  await user.click(button('Pick'))
  await user.type(screen.getByLabelText('Comment'), 'Crack in the wall')
  read.mockResolvedValue(scanOf(7))
  await choose()
  await screen.findByLabelText('scan of 7')
  // Nothing of it shows over the file, and it can't be posted there.
  expect(screen.queryByText(/^x 0\.00/)).toBeNull()
  expect(screen.queryByText('+')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Post comment' })).toBeNull()
  expect(screen.queryByRole('textbox')).toBeNull()

  await user.click(button('Back to the sample'))
  expect(screen.getByText('x 0.00, y 0.00, height 0.00 m')).toBeTruthy()
  expect(screen.getByText('+')).toBeTruthy()
  expect(screen.getByLabelText<HTMLTextAreaElement>('Comment').value).toBe('Crack in the wall')
  await user.click(button('Post comment'))
  expect(await screen.findByRole('button', { name: 'Comment 2, open: Crack in the wall' })).toBeTruthy()
})

it('says how many points of a big file it shows', async () => {
  const { choose } = await start()
  read.mockResolvedValue(scanOf(2_000_000, 8_400_000))
  await choose()
  expect(await screen.findByText('Showing 2,000,000 of 8,400,000 points.')).toBeTruthy()
})

it('says what is wrong with a file and keeps the scan that was there', async () => {
  const { user, choose } = await start()
  await user.click(button('Pick'))
  read.mockRejectedValue(new ScanError('This isn’t a LAS or LAZ file. Choose another.'))
  await choose()
  expect((await screen.findByText(/This isn’t a LAS/)).getAttribute('role')).toBe('alert')
  expect(screen.getByLabelText('scan of 1')).toBeTruthy()
  expect(useViewer.getState().draft).not.toBeNull()

  read.mockResolvedValue(scanOf(7))
  await choose()
  expect(await screen.findByLabelText('scan of 7')).toBeTruthy()
  expect(screen.queryByText(/This isn’t a LAS/)).toBeNull()
})

it('can stop reading a file', async () => {
  const { user, choose } = await start()
  let finish!: (scan: Scan) => void
  read.mockReturnValue(new Promise((resolve) => (finish = resolve)))
  await choose()
  expect(await screen.findByText('Reading east drift.laz.')).toBeTruthy()
  await user.click(button('Cancel'))
  expect(read.mock.calls[0][1]?.aborted).toBe(true)
  await act(async () => finish(scanOf(7)))
  expect(screen.getByLabelText('scan of 1')).toBeTruthy()
  expect(screen.queryByText('Reading east drift.laz.')).toBeNull()
  expect(button('Open file')).toBeTruthy()
})

it('can still stop reading when the window gets as narrow as a phone', async () => {
  const { user, choose } = await start()
  read.mockReturnValue(new Promise(() => {}))
  await choose()
  phone = true
  act(() => useViewer.getState().setPointSize(3)) // draws the page again
  expect(screen.queryByText('Point size')).toBeNull()
  expect(screen.getByText('Reading east drift.laz.')).toBeTruthy()
  await user.click(button('Cancel'))
  expect(read.mock.calls[0][1]?.aborted).toBe(true)
  expect(screen.queryByRole('button', { name: 'Open file' })).toBeNull()
  expect(document.activeElement).toBe(screen.getByLabelText('scan of 1'))
})

it('stops reading when the page is left', async () => {
  const { choose, unmount } = await start()
  read.mockReturnValue(new Promise(() => {}))
  await choose()
  unmount()
  expect(read.mock.calls[0][1]?.aborted).toBe(true)
})

it('has no comments over a local file on a phone, and a way back', async () => {
  phone = true
  const { user } = await start()
  expect(screen.queryByRole('button', { name: 'Open file' })).toBeNull()
  act(() => useViewer.getState().openLocal({ name: 'a.las', scan: scanOf(7) }))
  expect(pins()).toHaveLength(0)
  expect(screen.queryByRole('button', { name: /^Comments/ })).toBeNull()
  await user.click(button('Back to the sample'))
  expect(pins()).toHaveLength(1)
  expect(document.activeElement).toBe(screen.getByLabelText('scan of 1'))
})

it('is for viewing only on a phone, and a pin opens its comment clear of the sheet', async () => {
  phone = true
  const { user } = await start()
  const scan = screen.getByLabelText('scan of 1')
  for (const name of ['Pick', 'Reset view', 'Open file', 'Reply', 'Resolve', 'Edit', 'Delete']) {
    expect(screen.queryByRole('button', { name })).toBeNull()
  }
  expect(scan.dataset.insetBottom).toBe('68')
  await user.click(pins()[0])
  expect(useViewer.getState()).toMatchObject({
    sheetOpen: true,
    focus: { position: camera.position, target: [0, 0, 0] },
  })
  expect(Number(scan.dataset.insetBottom)).toBeCloseTo(window.innerHeight * 0.6)
})

it('does not fly to an old comment when the page opens again', async () => {
  const { unmount } = await start()
  act(() => useViewer.getState().focusOn(camera))
  unmount()
  expect(useViewer.getState().focus).toBeNull()
})

it('keeps every pin during a search, and a pin ends the search to show its comment', async () => {
  const { user } = await start()
  await user.type(screen.getByRole('searchbox', { name: 'Search comments' }), 'gas')
  expect(screen.getByText('No matches')).toBeTruthy()
  expect(pins()).toHaveLength(1)
  await user.click(pins()[0])
  expect(useViewer.getState()).toMatchObject({ query: '', panelOpen: true })
  expect(screen.getByRole('article', { name: 'Comment 1 by You' }).dataset.selected).toBe('true')
})

/** What `canvas.getContext` gives: null in a browser without WebGL. */
function breakScan(count: number, context: object | null) {
  broken = count
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as null)
}

it('says that the browser can’t show 3D, and keeps the comments', async () => {
  breakScan(1, null)
  renderPage()
  expect(await screen.findByText('This browser can’t show 3D')).toBeTruthy()
  expect(screen.queryByText(/Secret detail/)).toBeNull()
  expect(screen.queryByText(/Click a spot/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Reset view' })).toBeNull()

  const user = userEvent.setup()
  const row = await screen.findByRole('article', { name: 'Comment 1 by You' })
  expect(row.textContent).toContain('Loose rock')
  await user.click(button('Resolve'))
  expect(await screen.findByRole('button', { name: 'Reopen' })).toBeTruthy()
})

it('says that the scan can’t be drawn when it is not the browser', async () => {
  breakScan(1, {})
  renderPage()
  expect(await screen.findByText('The 3D view stopped working')).toBeTruthy()
  expect(screen.queryByText(/This browser/)).toBeNull()
  expect(button('Reload the page')).toBeTruthy()
})

it('can go back to the sample from a local file that can’t be drawn', async () => {
  const { user, choose } = await start()
  breakScan(7, {})
  read.mockResolvedValue(scanOf(7))
  await choose()
  expect(await screen.findByText('The 3D view stopped working')).toBeTruthy()
  await user.click(button('Back to the sample'))
  expect(screen.getByLabelText('scan of 1')).toBeTruthy()
  expect(screen.queryByText('The 3D view stopped working')).toBeNull()
})

it.each([false, true])('says once that saved comments were damaged, and where the copy is (phone: %s)', async (isPhone) => {
  phone = isPhone
  const saved = JSON.parse(localStorage.getItem('drift.comments')!)
  saved.comments.push({ id: 'damaged' })
  localStorage.setItem('drift.comments', JSON.stringify(saved))
  const { user, unmount } = await start()
  const notice = screen.getByText(/comments saved in this browser were damaged/)
  expect(notice.textContent).toContain('drift.comments.backup')
  await user.click(button('Close'))
  expect(screen.queryByText(/were damaged/)).toBeNull()
  unmount()
  await start()
  expect(screen.queryByText(/were damaged/)).toBeNull()
})
