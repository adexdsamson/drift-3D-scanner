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
  ['a local file opens', true, () => useViewer.getState().openLocal({ name: 'a.las', scan: {} as Scan })],
  ['the sample comes back', true, () => useViewer.getState().closeLocal()],
  ['the scan is left', false, () => useViewer.getState().leaveScan()],
])('forgets the camera and the choice when %s, and keeps the draft: %s', (_, keeps, change) => {
  const pose: CameraPose = { position: [1, 2, 3], target: [0, 0, 0] }
  const draft = { point: [0, 0, 0] as [number, number, number], camera: pose }
  useViewer.getState().startDraft(draft)
  useViewer.getState().select('one')
  useViewer.getState().focusOn(pose)
  change()
  expect(useViewer.getState()).toMatchObject({
    focus: null,
    draft: keeps ? draft : null,
    selection: null,
  })
})
