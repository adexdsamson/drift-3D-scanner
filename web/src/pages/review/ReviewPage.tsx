import { useRef, useState } from 'react'
import { ScanView, type ScanViewHandle } from '@/components/layouts/ScanViewer/ScanView'
import { ViewControls } from '@/components/layouts/ScanViewer/ViewControls'
import { Button } from '@/components/ui/button'
import { useScan } from '@/services/scan'
import { useViewer } from '@/store/viewerSlice'
import type { Scan, Vec3 } from '@/types/scan'

const SAMPLE_URL = `${import.meta.env.BASE_URL}sample.ply`

function Review({ scan }: { scan: Scan }) {
  const view = useRef<ScanViewHandle>(null)
  const pointSize = useViewer((state) => state.pointSize)
  const focus = useViewer((state) => state.focus)
  const [picked, setPicked] = useState<Vec3 | null>(null)

  return (
    <main className="h-full">
      <ScanView ref={view} scan={scan} pointSize={pointSize} focus={focus} onPick={setPicked} />
      <output className="material absolute top-20 left-3 rounded-md px-3.5 py-2 text-[13px] tabular-nums empty:hidden">
        {picked &&
          `E ${picked[0].toFixed(2)}, N ${picked[1].toFixed(2)}, height ${picked[2].toFixed(2)} m`}
      </output>
      <ViewControls scan={scan} onReset={() => view.current?.resetView()} />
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
