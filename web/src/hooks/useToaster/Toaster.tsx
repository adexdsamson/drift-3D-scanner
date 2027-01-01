import { useEffect } from 'react'
import { useToasterStore } from './useToaster'

const SHOWN_FOR = 3000

/** Shows the toasts. `insetRight` is the width of a panel to stay clear of, in pixels. */
export function Toaster({ insetRight = 0 }: { insetRight?: number }) {
  const toast = useToasterStore((state) => state.toast)
  const clear = useToasterStore((state) => state.clear)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(clear, SHOWN_FOR)
    return () => clearTimeout(timer)
  }, [toast, clear])

  // Always in the page: screen readers announce changes to a status, not new ones.
  return (
    <div
      role="status"
      className="pointer-events-none absolute bottom-6 left-0 z-10 flex justify-center px-3"
      style={{ right: insetRight }}
    >
      {toast && (
        <p
          key={toast.id}
          className="material max-w-[440px] rounded-md px-4 py-2.5 text-sm transition-[opacity,translate] duration-[220ms] ease-[cubic-bezier(.23,1,.32,1)] motion-reduce:transition-opacity starting:translate-y-3 starting:opacity-0 motion-reduce:starting:translate-y-0"
        >
          {toast.message}
        </p>
      )}
    </div>
  )
}
