import { cn } from '@/lib/utils'

const LOOKS = {
  open: 'border-card bg-pin-open text-on-pin-open',
  resolved: 'border-pin-resolved bg-card text-pin-resolved',
  draft: 'border-dashed border-card bg-pin-open text-on-pin-open',
}

type PinProps =
  | { status: 'open' | 'resolved'; number: number; selected?: boolean }
  | { status: 'draft'; number?: undefined; selected?: undefined }

/** The mark of a comment. It has no name of its own, so whatever holds it needs one. */
function Pin({ status, number, selected = false }: PinProps) {
  return (
    <span
      aria-hidden
      data-slot="pin"
      className={cn(
        'grid size-7 shrink-0 place-items-center rounded-full border-2 text-[13px] font-bold tabular-nums shadow-[0_2px_6px_rgba(0,0,0,0.35)]',
        LOOKS[status],
        selected && 'outline-[3px] outline-offset-2 outline-primary',
      )}
    >
      {status === 'resolved' ? '✓' : status === 'draft' ? '+' : number}
    </span>
  )
}

export { Pin }
