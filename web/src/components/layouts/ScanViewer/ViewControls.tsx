import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { heightRange } from '@/lib/scan/colour'
import type { LocalFile } from '@/services/scan'
import { useViewer } from '@/store/viewerSlice'
import type { Scan } from '@/types/scan'
import { FileStatus } from './FileStatus'
import { HeightLegend } from './HeightLegend'

/** The height legend and the view settings, bottom left. */
export function ViewControls({
  scan,
  legendOnly = false,
  file,
  onReset,
  onFileGone,
}: {
  scan: Scan
  /** For phones: no settings, and higher up to make room for the sheet. */
  legendOnly?: boolean
  file: LocalFile
  onReset: () => void
  /** A button of the file went away with the focus. */
  onFileGone: () => void
}) {
  const pointSize = useViewer((state) => state.pointSize)
  const setPointSize = useViewer((state) => state.setPointSize)
  const [min, max] = useMemo(() => heightRange(scan.positions), [scan])

  const legend = <HeightLegend min={min + scan.offset[2]} max={max + scan.offset[2]} />

  if (legendOnly) {
    return (
      <div className="material absolute bottom-20 left-3 grid gap-3 p-3">
        {legend}
        <FileStatus file={file} canOpen={false} onGone={onFileGone} />
      </div>
    )
  }
  return (
    <section
      aria-label="View"
      className="material absolute bottom-3 left-3 grid grid-cols-[auto_150px] gap-4 p-4"
    >
      {legend}
      <div className="grid content-between gap-2">
        <Slider
          label="Point size"
          min={1}
          max={5}
          step={0.5}
          value={pointSize}
          onValueChange={setPointSize}
          format={(value) => `${value} px`}
        />
        <Button variant="secondary" size="sm" onClick={onReset}>
          Reset view
        </Button>
        <FileStatus file={file} />
      </div>
    </section>
  )
}
