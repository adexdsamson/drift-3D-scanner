import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { loadScan, StalledError } from '@/lib/scan/load'
import { openLocalScan, ScanError } from '@/lib/scan/localFile'
import { useViewer } from '@/store/viewerSlice'

const SAMPLE_URL = `${import.meta.env.BASE_URL}sample.ply`
/** The size of web/public/sample.ply. A test checks it. */
export const SAMPLE_BYTES = 24_999_996

const inMB = (bytes: number) => Math.floor(bytes / 1_000_000)

/** The sample never changes while the page is open, so load it once. `loaded` is in whole MB. */
export function useSample() {
  const [loaded, setLoaded] = useState<{ done: number; total: number } | null>(null)
  const scan = useQuery({
    queryKey: ['sample'],
    queryFn: () => {
      setLoaded(null)
      return loadScan(SAMPLE_URL, {
        size: SAMPLE_BYTES,
        onProgress: (bytes, size = SAMPLE_BYTES) => {
          const done = inMB(bytes)
          // Data comes many times a second. Draw only when the number changes.
          setLoaded((old) => (old?.done === done ? old : { done, total: Math.round(size / 1_000_000) }))
        },
      })
    },
    staleTime: Infinity,
    gcTime: Infinity,
    // The person has waited long enough, and can choose to try again.
    retry: (failures, error) => failures < 1 && !(error instanceof StalledError),
  })
  return { scan, loaded }
}

/** Opens a file from this computer in the viewer. A new file stops the one that is being read. */
export function useLocalFile() {
  const openLocal = useViewer((state) => state.openLocal)
  const current = useRef<AbortController>(null)
  const [reading, setReading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => () => current.current?.abort(), [])

  function cancel() {
    current.current?.abort()
    setReading(null)
    setError(null)
  }

  async function open(file: File) {
    cancel()
    const { signal } = (current.current = new AbortController())
    setReading(file.name)
    try {
      const scan = await openLocalScan(file, signal)
      if (signal.aborted) return
      openLocal({ name: file.name, scan })
    } catch (reason) {
      if (signal.aborted) return
      if (!(reason instanceof ScanError)) console.error(reason)
      setError(reason instanceof ScanError ? reason.message : 'Couldn’t open this file. Try again.')
    }
    setReading(null)
  }

  return { reading, error, open, cancel }
}

export type LocalFile = ReturnType<typeof useLocalFile>
