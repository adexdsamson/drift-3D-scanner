import { Outlet } from 'react-router'
import { useViewer, type LocalScan } from '@/store/viewerSlice'

function LocalDetails({ name, scan: { count, total = count } }: LocalScan) {
  return (
    <>
      <p className="truncate">{name}</p>
      {count < total && (
        <p>
          Showing {count.toLocaleString('en')} of {total.toLocaleString('en')} points.
        </p>
      )}
      <p>This file stays on your computer. Comments are only for the sample.</p>
    </>
  )
}

/** The scan fills the window. Controls float at its edges. Clipped, because hidden can still scroll. */
export function ViewerLayout() {
  const local = useViewer((state) => state.local)
  return (
    <div className="relative h-dvh w-full overflow-clip bg-viewport">
      <Outlet />
      <header className="material absolute top-3 left-3 max-w-[min(20rem,calc(100%-1.5rem))] px-4 py-2">
        <h1 className="text-base font-semibold">Drift</h1>
        <div role="status" className="text-xs text-muted-foreground">
          {local ? <LocalDetails {...local} /> : <p>Synthetic sample tunnel, not a real scan</p>}
        </div>
      </header>
    </div>
  )
}
