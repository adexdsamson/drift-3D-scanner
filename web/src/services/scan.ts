import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { loadScan } from '@/lib/scan/load'
import { openLocalScan, ScanError } from '@/lib/scan/localFile'
import { useViewer } from '@/store/viewerSlice'

/** The sample never changes while the page is open, so load it once. */
export function useScan(url: string) {
  return useQuery({
    queryKey: ['scan', url],
    queryFn: () => loadScan(url),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
  })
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
