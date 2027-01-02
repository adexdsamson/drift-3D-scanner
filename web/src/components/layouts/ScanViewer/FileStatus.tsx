import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import type { LocalFile } from '@/services/scan'
import { useViewer } from '@/store/viewerSlice'

/** Opens a LAS or LAZ file from this computer, and says what happened. */
export function FileStatus({
  file,
  canOpen = true,
  onGone,
}: {
  file: LocalFile
  /** Without it, a file that is being read or shown can still be stopped or closed. */
  canOpen?: boolean
  /** The button that was pressed goes away, and no other is here to take the focus. */
  onGone?: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const local = useViewer((state) => state.local)
  const closeLocal = useViewer((state) => state.closeLocal)
  const { reading, error, open, cancel } = file

  if (!canOpen && !local && !reading && !error) return null

  return (
    <div className="grid max-w-[150px] gap-2 text-[13px]">
      {canOpen && (
        <input
          ref={input}
          type="file"
          accept=".las,.laz"
          aria-label="LAS or LAZ file"
          hidden
          onChange={({ target }) => {
            const chosen = target.files?.[0]
            if (chosen) void open(chosen)
            target.value = '' // so that the same file can be chosen again
          }}
        />
      )}
      {/* One button, so that it keeps the focus. */}
      {(canOpen || reading) && (
        <Button
          ref={button}
          variant="secondary"
          size="sm"
          onClick={() => {
            if (!reading) return input.current!.click()
            cancel()
            if (!canOpen) onGone?.()
          }}
        >
          {reading ? 'Cancel' : 'Open file'}
        </Button>
      )}
      {local && !reading && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            closeLocal()
            if (button.current) button.current.focus()
            else onGone?.()
          }}
        >
          Back to the sample
        </Button>
      )}
      <p role="status" className="line-clamp-3 break-words text-muted-foreground empty:hidden">
        {reading && `Reading ${reading}.`}
      </p>
      <p role="alert" className="text-destructive empty:hidden">
        {error}
      </p>
    </div>
  )
}
