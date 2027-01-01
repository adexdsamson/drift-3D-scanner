import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { heightRange } from '@/lib/scan/colour'
import { useViewer } from '@/store/viewerSlice'
import type { Scan } from '@/types/scan'
import { HeightLegend } from './HeightLegend'

/** The height legend and the view settings, bottom left. */
export function ViewControls({ scan, onReset }: { scan: Scan; onReset: () => void }) {
  const pointSize = useViewer((state) => state.pointSize)
  const setPointSize = useViewer((state) => state.setPointSize)
  const [min, max] = useMemo(() => heightRange(scan.positions), [scan])

  return (
    <section
      aria-label="View"
      className="material absolute bottom-3 left-3 grid grid-cols-[auto_150px] gap-4 p-4"
    >
      <HeightLegend min={min + scan.offset[2]} max={max + scan.offset[2]} />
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
      </div>
    </section>
  )
}
