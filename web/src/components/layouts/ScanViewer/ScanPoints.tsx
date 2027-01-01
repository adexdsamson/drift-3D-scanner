import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry } from 'three'
import { colourByHeight, heightRange } from '@/lib/scan/colour'
import { useThemeColour } from '@/lib/theme'
import type { Scan } from '@/types/scan'

/** The scan's points, coloured by height with the theme's ramp. */
export function ScanPoints({ scan, pointSize }: { scan: Scan; pointSize: number }) {
  const invalidate = useThree((state) => state.invalidate)
  const low = useThemeColour('--ramp-1')
  const lowMid = useThemeColour('--ramp-2')
  const highMid = useThemeColour('--ramp-3')
  const high = useThemeColour('--ramp-4')

  const geometry = useMemo(() => {
    return new BufferGeometry()
      .setAttribute('position', new BufferAttribute(scan.positions, 3))
      .setAttribute('color', new BufferAttribute(new Float32Array(scan.positions.length), 3))
  }, [scan])
  useEffect(() => () => geometry.dispose(), [geometry])

  useLayoutEffect(() => {
    const colour = geometry.getAttribute('color') as BufferAttribute
    const range = heightRange(scan.positions)
    colourByHeight(scan.positions, range, [low, lowMid, highMid, high], colour.array as Float32Array)
    colour.needsUpdate = true
    invalidate()
  }, [scan, geometry, low, lowMid, highMid, high, invalidate])

  return (
    <points geometry={geometry} frustumCulled={false}>
      <pointsMaterial vertexColors size={pointSize} sizeAttenuation={false} toneMapped={false} />
    </points>
  )
}
