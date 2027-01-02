import { useEffect, useRef, useState } from 'react'
import { CommentPanel, PANEL_INSET } from '@/components/layouts/CommentPanel/CommentPanel'
import { CommentSheet, SHEET_INSET } from '@/components/layouts/CommentPanel/CommentSheet'
import { DamageNotice } from '@/components/layouts/CommentPanel/DamageNotice'
import { Pins } from '@/components/layouts/ScanViewer/Pins'
import { ScanBoundary } from '@/components/layouts/ScanViewer/ScanBoundary'
import { ScanView, type ScanViewHandle } from '@/components/layouts/ScanViewer/ScanView'
import { ViewControls } from '@/components/layouts/ScanViewer/ViewControls'
import { RoomControls } from '@/components/layouts/RoomControls/RoomControls'
import { SwitchRoomDialog } from '@/components/layouts/RoomControls/RoomDialogs'
import { RoomStatus } from '@/components/layouts/RoomControls/RoomStatus'
import { useHasRoomControls } from '@/components/layouts/RoomControls/useHasRoomControls'
import { Button } from '@/components/ui/button'
import { useAuthentication } from '@/hooks/useAuthentication'
import { useIsPhone } from '@/hooks/useIsPhone'
import { useWindowHeight } from '@/hooks/useWindowHeight'
import { Toaster } from '@/hooks/useToaster'
import { openSheetInset } from '@/lib/sheet'
import { useAccess } from '@/services/comments/access'
import { CommentsProvider } from '@/services/comments/CommentsProvider'
import { useComments } from '@/services/comments/hooks'
import { useLocalFile, useSample } from '@/services/scan'
import { isShared, useAuth } from '@/store/authSlice'
import { useViewer } from '@/store/viewerSlice'
import type { Scan } from '@/types/scan'

function Review({ sample }: { sample: Scan }) {
  const view = useRef<ScanViewHandle>(null)
  const phone = useIsPhone()
  const comments = useComments().data ?? []
  const { pointSize, focus, panelOpen, selection, showComment, draft, startDraft } = useViewer()
  const setQuery = useViewer((state) => state.setQuery)
  const sheetOpen = useViewer((state) => state.sheetOpen)
  const setSheetOpen = useViewer((state) => state.setSheetOpen)
  const local = useViewer((state) => state.local)
  const draftPoint = phone || local ? undefined : draft?.point
  const leaveScan = useViewer((state) => state.leaveScan)
  const file = useLocalFile()
  const scan = local?.scan ?? sample
  const [failed, setFailed] = useState<Scan | null>(null)
  const canDraw = failed !== scan
  const canComment = !phone && !local
  const canAdd = useAccess().add && canComment
  const shared = useAuth(isShared)
  const lowered = useHasRoomControls()
  const insetRight = panelOpen && canComment ? PANEL_INSET : 0
  const sheetInset = openSheetInset(useWindowHeight())
  const insetBottom = phone && !local ? (sheetOpen ? sheetInset : SHEET_INSET) : 0

  // Or the page would fly to an old comment when it opens again.
  useEffect(() => leaveScan, [leaveScan])

  return (
    <main className="h-full">
      <ScanBoundary
        scan={scan}
        onFail={() => setFailed(scan)}
        insetRight={insetRight}
        insetBottom={insetBottom}
      >
        <ScanView
          ref={view}
          scan={scan}
          pointSize={pointSize}
          focus={focus}
          onPick={canAdd ? (point, camera) => startDraft({ point, camera }) : undefined}
          insetRight={insetRight}
          insetBottom={insetBottom}
        >
          {!local && (
            <Pins
              comments={comments}
              selectedId={selection?.id}
              draft={draftPoint}
              onSelect={(comment) => {
                setQuery('') // or its row can be out of the results
                showComment(comment, phone)
                if (phone) setSheetOpen(true) // or its words stay out of sight
              }}
            />
          )}
        </ScanView>
      </ScanBoundary>
      <div className="pointer-events-none absolute top-23 left-3 grid max-w-[calc(100%-1.5rem)] justify-items-start gap-2 *:pointer-events-auto">
        <output className="material rounded-md px-3.5 py-2 text-[13px] tabular-nums empty:hidden">
          {draftPoint &&
            `x ${draftPoint[0].toFixed(2)}, y ${draftPoint[1].toFixed(2)}, height ${draftPoint[2].toFixed(2)} m`}
        </output>
        {!local && <RoomStatus />}
        {!local && !shared && <DamageNotice />}
      </div>
      {canComment && <RoomControls />}
      <SwitchRoomDialog />
      {/* Without 3D they do nothing, except for the way back from a local file. */}
      {(canDraw || local) && (
        <ViewControls
          scan={scan}
          legendOnly={phone}
          file={file}
          onReset={() => view.current?.resetView()}
          onFileGone={() => view.current?.focus()}
        />
      )}
      {/* Hidden, not removed, so that a narrower window or a local file does not lose a reply. */}
      <CommentPanel
        hidden={!canComment}
        lowered={lowered}
        canPin={canDraw}
        onCancelDraft={() => view.current?.focus()}
      />
      {phone && !local && <CommentSheet />}
      <Toaster insetRight={insetRight} />
    </main>
  )
}

export function ReviewPage() {
  const { scan, loaded } = useSample()
  useAuthentication() // now, so that the server wakes while the scan loads

  if (scan.data)
    return (
      <CommentsProvider>
        <Review sample={scan.data} />
      </CommentsProvider>
    )
  return (
    <main className="grid h-full place-content-center justify-items-center gap-3 text-sm">
      {scan.isError ? (
        <>
          <p role="alert">Couldn’t load the scan. {scan.error.message}</p>
          <Button onClick={() => scan.refetch()}>Try again</Button>
        </>
      ) : (
        <>
          {/* Apart, or a screen reader would say each new number. */}
          <p role="status" className="sr-only">
            Loading the scan.
          </p>
          <p aria-hidden="true" className="tabular-nums">
            {loaded ? `Loading the scan, ${loaded.done} of ${loaded.total} MB` : 'Loading the scan'}
          </p>
        </>
      )}
    </main>
  )
}
