import { create } from 'zustand'
import type { Comment, NewComment } from '@/types/comment'
import type { CameraPose, Scan } from '@/types/scan'

/** Where a comment that is being written will go. */
export type Draft = Pick<NewComment, 'point' | 'camera'>

/** A file from this computer. It has no comments: those belong to the sample. */
export type LocalScan = { name: string; scan: Scan }

export type PanelTab = 'comments' | 'history'

type ViewerState = {
  /** In CSS pixels. */
  pointSize: number
  setPointSize: (pointSize: number) => void
  /** The pose the camera was last sent to, in file coordinates. */
  focus: CameraPose | null
  focusOn: (pose: CameraPose) => void
  panelOpen: boolean
  setPanelOpen: (panelOpen: boolean) => void
  /** What the panel shows. Comments are the only choice without a room. */
  panelTab: PanelTab
  setPanelTab: (panelTab: PanelTab) => void
  /** The comments on a phone. */
  sheetOpen: boolean
  setSheetOpen: (sheetOpen: boolean) => void
  /** The chosen comment. A new object each time one is chosen. */
  selection: { id: string } | null
  select: (id: string) => void
  /**
   * Choose a comment and fly to where it was written. With `centred`, look straight at its point:
   * it can be out of view on a phone, which shows less than the screen it was written on.
   */
  showComment: (comment: Comment, centred?: boolean) => void
  /** What people search the comments for. */
  query: string
  setQuery: (query: string) => void
  draft: Draft | null
  startDraft: (draft: Draft) => void
  endDraft: () => void
  /** The open local file, or null for the sample. A draft stays, and is for the sample. */
  local: LocalScan | null
  openLocal: (local: LocalScan) => void
  closeLocal: () => void
  /** Forget what was chosen and where the draft was. */
  leaveScan: () => void
}

const NOTHING_CHOSEN = { focus: null, selection: null }

export const useViewer = create<ViewerState>()((set) => ({
  pointSize: 2,
  setPointSize: (pointSize) => set({ pointSize }),
  focus: null,
  // A new object each time, so that asking for the same pose again flies again.
  focusOn: (pose) => set({ focus: { ...pose } }),
  panelOpen: true,
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  panelTab: 'comments',
  setPanelTab: (panelTab) => set({ panelTab }),
  sheetOpen: false,
  setSheetOpen: (sheetOpen) => set({ sheetOpen }),
  selection: null,
  select: (id) => set({ selection: { id } }),
  showComment: ({ id, camera, point }, centred = false) =>
    set({
      selection: { id },
      focus: centred ? { ...camera, target: point } : { ...camera },
      panelOpen: true,
      panelTab: 'comments',
    }),
  query: '',
  setQuery: (query) => set({ query }),
  draft: null,
  startDraft: (draft) => set({ draft, selection: null, panelOpen: true, panelTab: 'comments' }),
  endDraft: () => set({ draft: null }),
  local: null,
  openLocal: (local) => set({ local, ...NOTHING_CHOSEN }),
  closeLocal: () => set({ local: null, ...NOTHING_CHOSEN }),
  leaveScan: () => set({ ...NOTHING_CHOSEN, draft: null }),
}))
