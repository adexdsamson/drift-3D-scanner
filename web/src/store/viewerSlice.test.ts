import { expect, it } from 'vitest'
import type { CameraPose } from '@/types/scan'
import { useViewer } from './viewerSlice'

it('flies again when the same pose is asked for twice', () => {
  const pose: CameraPose = { position: [1, 2, 3], target: [0, 0, 0] }
  useViewer.getState().focusOn(pose)
  const first = useViewer.getState().focus
  useViewer.getState().focusOn(pose)
  expect(useViewer.getState().focus).toEqual(pose)
  expect(useViewer.getState().focus).not.toBe(first)
})
