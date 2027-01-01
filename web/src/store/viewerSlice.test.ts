import { expect, it } from 'vitest'
import type { CameraPose, Scan } from '@/types/scan'
import { useViewer } from './viewerSlice'

it('flies again when the same pose is asked for twice', () => {
  const pose: CameraPose = { position: [1, 2, 3], target: [0, 0, 0] }
  useViewer.getState().focusOn(pose)
  const first = useViewer.getState().focus
  useViewer.getState().focusOn(pose)
  expect(useViewer.getState().focus).toEqual(pose)
  expect(useViewer.getState().focus).not.toBe(first)
})

it.each([
  ['a local file opens', () => useViewer.getState().openLocal({ name: 'a.las', scan: {} as Scan })],
  ['the sample comes back', () => useViewer.getState().closeLocal()],
  ['the scan is left', () => useViewer.getState().leaveScan()],
])('forgets where the camera, the draft and the choice were when %s', (_, change) => {
  const pose: CameraPose = { position: [1, 2, 3], target: [0, 0, 0] }
  useViewer.getState().startDraft({ point: [0, 0, 0], camera: pose })
  useViewer.getState().select('one')
  useViewer.getState().focusOn(pose)
  change()
  expect(useViewer.getState()).toMatchObject({ focus: null, draft: null, selection: null })
})
