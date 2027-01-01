import { Outlet } from 'react-router'

/** The scan fills the window. Controls float at its edges. Clipped, because hidden can still scroll. */
export function ViewerLayout() {
  return (
    <div className="relative h-dvh w-full overflow-clip bg-viewport">
      <Outlet />
      <header className="absolute top-3 left-3 material px-4 py-2">
        <h1 className="text-base font-semibold">Drift</h1>
        <p className="text-xs text-muted-foreground">Synthetic sample tunnel, not a real scan</p>
      </header>
    </div>
  )
}
