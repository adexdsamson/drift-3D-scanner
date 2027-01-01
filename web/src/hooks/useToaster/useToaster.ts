import { create } from 'zustand'

type ToasterState = {
  /** `id` is new each time, so that the same words twice are two toasts. */
  toast: { id: number; message: string } | null
  show: (message: string) => void
  clear: () => void
}

export const useToasterStore = create<ToasterState>()((set) => ({
  toast: null,
  show: (message) => set(({ toast }) => ({ toast: { id: (toast?.id ?? 0) + 1, message } })),
  clear: () => set({ toast: null }),
}))

/**
 * Returns a function that shows a message for 3 seconds. Use it for finished
 * actions, not for an error that the person must act on.
 */
export const useToaster = () => useToasterStore((state) => state.show)
