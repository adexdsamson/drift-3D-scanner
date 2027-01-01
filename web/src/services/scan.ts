import { useQuery } from '@tanstack/react-query'
import { loadScan } from '@/lib/scan/load'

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
