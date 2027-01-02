import { useEffect, useState } from 'react'
import { embed } from '@/lib/search/embed'
import { mentions, rank } from '@/lib/search/search'
import { useViewer } from '@/store/viewerSlice'
import type { Comment } from '@/types/comment'

/** Waits for a pause in typing. */
const PAUSE = 300

type Order = { of: string; byId: Map<string, number> }

/**
 * What the search box finds. By words at once, and by meaning as soon as the model is ready.
 * Without the model it stays with words.
 */
export function useSearch(comments: Comment[]) {
  const text = useViewer((state) => state.query).trim()
  /** The place of each comment, by id, and the text it is for. */
  const [places, setPlaces] = useState<Order | 'failed' | null>(null)
  if (!text && places) setPlaces(null)

  useEffect(() => {
    if (!text || !comments.length) return
    let stale = false
    const timer = setTimeout(async () => {
      const next = await rank(text, comments, embed).then(
        (ranked) => ({ of: text, byId: new Map(ranked.map(({ id }, place) => [id, place])) }),
        () => 'failed' as const,
      )
      if (!stale) setPlaces(next)
    }, PAUSE)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [text, comments])

  if (!text) return null
  if (places && places !== 'failed') {
    // The last order stays until the next one is ready. A comment that is new goes last.
    const placeOf = ({ id }: Comment) => places.byId.get(id) ?? places.byId.size
    const found = [...comments].sort((a, b) => placeOf(a) - placeOf(b))
    const by = places.of === text ? ('meaning' as const) : ('last meaning' as const)
    return { text, found, by }
  }
  const found = comments.filter((comment) => mentions(comment, text))
  return { text, found, by: places ? ('words' as const) : ('words for now' as const) }
}

export type Search = ReturnType<typeof useSearch>
