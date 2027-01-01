import { useMemo } from 'react'
import { OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Button } from '@/components/ui/button'
import { useThemeColour } from '@/lib/theme'
import { useScan } from '@/services/scan'
import type { Scan } from '@/types/scan'

const SAMPLE_URL = `${import.meta.env.BASE_URL}sample.ply`

function ScanCanvas({ scan }: { scan: Scan }) {
  const colour = useThemeColour('--muted-foreground')
  // The points are centred on 0,0,0, so the furthest one gives the scan's size.
  const radius = useMemo(() => {
    let furthest = 0
    const p = scan.positions
    for (let i = 0; i < p.length; i += 3) {
      furthest = Math.max(furthest, Math.hypot(p[i], p[i + 1], p[i + 2]))
    }
    return furthest || 1
  }, [scan])

  return (
    <Canvas
      frameloop="demand"
      camera={{
        up: [0, 0, 1], // PLY scans are Z-up
        position: [-radius * 0.8, -radius * 1.2, radius * 0.8],
        near: radius / 1000,
        far: radius * 20,
      }}
    >
      <points>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[scan.positions, 3]} />
        </bufferGeometry>
        <pointsMaterial color={colour} size={0.06} />
      </points>
      <OrbitControls makeDefault />
    </Canvas>
  )
}

export function ReviewPage() {
  const scan = useScan(SAMPLE_URL)

  if (scan.data) {
    return (
      <main className="h-full">
        <ScanCanvas scan={scan.data} />
      </main>
    )
  }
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
