import { Outlet } from 'react-router'
import { useAuth } from '@/store/authSlice'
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

const LINK = 'underline underline-offset-2 hover:text-foreground'

/** The licence of the sample asks for this credit, and to say that it was changed. */
function SampleCredit() {
  return (
    <p>
      <a className={LINK} href="https://zenodo.org/records/18835599" target="_blank" rel="noreferrer">
        UWB Measurements and 3D Model of a Mine Tunnel
      </a>
      , thinned,{' '}
      <a
        className={LINK}
        href="https://creativecommons.org/licenses/by/4.0/"
        target="_blank"
        rel="noreferrer"
      >
        CC BY 4.0
      </a>
    </p>
  )
}

/** The scan fills the window. Controls float at its edges. Clipped, because hidden can still scroll. */
export function ViewerLayout() {
  const local = useViewer((state) => state.local)
  const role = useAuth((state) => state.session?.role)
  return (
    <div className="relative h-dvh w-full overflow-clip bg-viewport">
      <Outlet />
      <header className="material absolute top-3 left-3 max-w-[min(20rem,calc(100%-1.5rem))] px-4 py-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-base font-semibold">Drift</h1>
          {role && !local && (
            <span className="rounded-full border border-input px-2 text-xs leading-5 font-medium">
              <span className="sr-only">Your role: </span>
              {role}
            </span>
          )}
        </div>
        <div role="status" className="text-xs text-muted-foreground">
          {local ? <LocalDetails {...local} /> : <SampleCredit />}
        </div>
      </header>
    </div>
  )
}
