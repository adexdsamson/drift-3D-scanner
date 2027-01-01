import { useRef } from 'react'
import { CommentPanel, PANEL_INSET } from '@/components/layouts/CommentPanel/CommentPanel'
import { CommentSheet, SHEET_INSET } from '@/components/layouts/CommentPanel/CommentSheet'
import { Pins } from '@/components/layouts/ScanViewer/Pins'
import { ScanView, type ScanViewHandle } from '@/components/layouts/ScanViewer/ScanView'
import { ViewControls } from '@/components/layouts/ScanViewer/ViewControls'
import { Button } from '@/components/ui/button'
import { useIsPhone } from '@/hooks/useIsPhone'
import { Toaster } from '@/hooks/useToaster'
import { useComments } from '@/services/comments/hooks'
import { useScan } from '@/services/scan'
import { useViewer } from '@/store/viewerSlice'
import type { Scan } from '@/types/scan'

const SAMPLE_URL = `${import.meta.env.BASE_URL}sample.ply`

function Review({ scan }: { scan: Scan }) {
  const view = useRef<ScanViewHandle>(null)
  const phone = useIsPhone()
  const comments = useComments().data ?? []
  const { pointSize, focus, panelOpen, selection, showComment, draft, startDraft } = useViewer()
  const setSheetOpen = useViewer((state) => state.setSheetOpen)
  const draftPoint = phone ? undefined : draft?.point
  const insetRight = panelOpen && !phone ? PANEL_INSET : 0

  return (
    <main className="h-full">
      <ScanView
        ref={view}
        scan={scan}
        pointSize={pointSize}
        focus={focus}
        onPick={phone ? undefined : (point, camera) => startDraft({ point, camera })}
        insetRight={insetRight}
        insetBottom={phone ? SHEET_INSET : 0}
      >
        <Pins
          comments={comments}
          selectedId={selection?.id}
          draft={draftPoint}
          onSelect={(comment) => {
            showComment(comment)
            if (phone) setSheetOpen(true) // or its words stay out of sight
          }}
        />
      </ScanView>
      <output className="material absolute top-20 left-3 rounded-md px-3.5 py-2 text-[13px] tabular-nums empty:hidden">
        {draftPoint &&
          `E ${draftPoint[0].toFixed(2)}, N ${draftPoint[1].toFixed(2)}, height ${draftPoint[2].toFixed(2)} m`}
      </output>
      <ViewControls scan={scan} legendOnly={phone} onReset={() => view.current?.resetView()} />
      {/* Hidden on a phone, not removed, so that a narrower window does not lose what was typed. */}
      <CommentPanel hidden={phone} onCancelDraft={() => view.current?.focus()} />
      {phone && <CommentSheet />}
      <Toaster insetRight={insetRight} />
    </main>
  )
}

export function ReviewPage() {
  const scan = useScan(SAMPLE_URL)

  if (scan.data) return <Review scan={scan.data} />
  return (
    <main className="grid h-full place-content-center justify-items-center gap-3 text-sm">
      {scan.isError ? (
        <>
          <p role="alert">Couldn’t load the scan. {scan.error.message}</p>
          <Button onClick={() => scan.refetch()}>Try again</Button>
        </>
      ) : (
        <p role="status">Loading the scan.</p>
      )}
    </main>
  )
}
