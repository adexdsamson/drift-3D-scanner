import { create } from 'zustand'
import type { CameraPose } from '@/types/scan'

type ViewerState = {
  /** In CSS pixels. */
  pointSize: number
  setPointSize: (pointSize: number) => void
  /** The pose the camera was last sent to, in file coordinates. */
  focus: CameraPose | null
  focusOn: (pose: CameraPose) => void
}

export const useViewer = create<ViewerState>()((set) => ({
  pointSize: 2,
  setPointSize: (pointSize) => set({ pointSize }),
  focus: null,
  // A new object each time, so that asking for the same pose again flies again.
  focusOn: (pose) => set({ focus: { ...pose } }),
}))
