import { create } from 'zustand'
import type { Comment, NewComment } from '@/types/comment'
import type { CameraPose } from '@/types/scan'

/** Where a comment that is being written will go. */
export type Draft = Pick<NewComment, 'point' | 'camera'>

type ViewerState = {
  /** In CSS pixels. */
  pointSize: number
  setPointSize: (pointSize: number) => void
  /** The pose the camera was last sent to, in file coordinates. */
  focus: CameraPose | null
  focusOn: (pose: CameraPose) => void
  panelOpen: boolean
  setPanelOpen: (panelOpen: boolean) => void
  /** The comments on a phone. */
  sheetOpen: boolean
  setSheetOpen: (sheetOpen: boolean) => void
  /** The chosen comment. A new object each time one is chosen. */
  selection: { id: string } | null
  select: (id: string) => void
  /** Choose a comment and fly to where it was written. */
  showComment: (comment: Comment) => void
  draft: Draft | null
  startDraft: (draft: Draft) => void
  endDraft: () => void
}

export const useViewer = create<ViewerState>()((set) => ({
  pointSize: 2,
  setPointSize: (pointSize) => set({ pointSize }),
  focus: null,
  // A new object each time, so that asking for the same pose again flies again.
  focusOn: (pose) => set({ focus: { ...pose } }),
  panelOpen: true,
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  sheetOpen: false,
  setSheetOpen: (sheetOpen) => set({ sheetOpen }),
  selection: null,
  select: (id) => set({ selection: { id } }),
  showComment: ({ id, camera }) =>
    set({ selection: { id }, focus: { ...camera }, panelOpen: true }),
  draft: null,
  startDraft: (draft) => set({ draft, selection: null, panelOpen: true }),
  endDraft: () => set({ draft: null }),
}))
