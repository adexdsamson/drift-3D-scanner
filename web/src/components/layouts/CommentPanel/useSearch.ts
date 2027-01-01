import { useEffect, useState } from 'react'
import { embed } from '@/lib/search/embed'
import { mentions, rank } from '@/lib/search/search'
import { useViewer } from '@/store/viewerSlice'
import type { Comment } from '@/types/comment'

/** Waits for a pause in typing. */
const PAUSE = 300

/**
 * What the search box finds. By words at once, and by meaning as soon as the model is ready.
 * Without the model it stays with words.
 */
export function useSearch(comments: Comment[]) {
  const text = useViewer((state) => state.query).trim()
  /** The place of each comment, by id. */
  const [places, setPlaces] = useState<Map<string, number> | 'failed' | null>(null)
  if (!text && places) setPlaces(null)

  useEffect(() => {
    if (!text || !comments.length) return
    let stale = false
    const timer = setTimeout(async () => {
      const next = await rank(text, comments, embed).then(
        (ranked) => new Map(ranked.map(({ id }, place) => [id, place])),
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
  if (places instanceof Map) {
    // The last order stays until the next one is ready. A comment that is new goes last.
    const placeOf = ({ id }: Comment) => places.get(id) ?? places.size
    const found = [...comments].sort((a, b) => placeOf(a) - placeOf(b))
    return { text, found, by: 'meaning' as const }
  }
  const found = comments.filter((comment) => mentions(comment, text))
  return { text, found, by: places ? ('words' as const) : ('words for now' as const) }
}

export type Search = ReturnType<typeof useSearch>
