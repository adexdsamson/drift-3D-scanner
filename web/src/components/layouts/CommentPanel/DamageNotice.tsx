import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { damageTold, findDamage } from '@/services/comments/localStore'

/** Says once that comments of this browser were damaged, and where the copy of them is. */
export function DamageNotice() {
  const [place, setPlace] = useState(findDamage)
  if (!place) return null
  return (
    <div
      role="status"
      className="material flex max-w-[min(24rem,100%)] items-center gap-3 px-4 py-2 text-sm"
    >
      <p className="min-w-0 wrap-anywhere">
        Some comments saved in this browser were damaged and may not show. Nothing was deleted: what
        was saved is in this browser’s local storage for this site, under “{place}”.
      </p>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          damageTold(place)
          setPlace(null)
        }}
      >
        Close
      </Button>
    </div>
  )
}
