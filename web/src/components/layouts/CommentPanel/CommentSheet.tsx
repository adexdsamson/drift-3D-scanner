import { useEffect, useRef } from 'react'
import type { PointerEvent } from 'react'
import { restsOpen, SHEET_HEIGHT } from '@/lib/sheet'
import { useComments } from '@/services/comments/hooks'
import { useViewer } from '@/store/viewerSlice'
import { CommentList } from './CommentList'
import { CommentRow } from './CommentRow'

/** How much of the sheet shows when it is closed, in pixels. */
export const SHEET_INSET = 68

const TAP = 6

type Drag = {
  pointerId: number
  startY: number
  from: number
  /** The latest position of the sheet, pointer and clock. */
  offset: number
  y: number
  time: number
  /** In pixels a millisecond, down is positive. */
  speed: number
  moved: boolean
}

/** The comments on a phone, for reading only. Tap or drag its top. */
export function CommentSheet() {
  const sheet = useRef<HTMLElement>(null)
  const drag = useRef<Drag | null>(null)
  const dragged = useRef(false)
  const comments = useComments()
  const open = useViewer((state) => state.sheetOpen)
  const setOpen = useViewer((state) => state.setSheetOpen)
  const selection = useViewer((state) => state.selection)
  const showComment = useViewer((state) => state.showComment)

  // Or it would be open when a wide window gets narrow again.
  useEffect(() => () => setOpen(false), [setOpen])

  const travel = () => sheet.current!.offsetHeight - SHEET_INSET

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary) return
    const { pointerId, clientY: y, timeStamp: time } = event
    event.currentTarget.setPointerCapture(pointerId)
    // From where it is now, which is between the two ends if it is still moving.
    const from = new DOMMatrix(getComputedStyle(sheet.current!).transform).m42
    drag.current = { pointerId, startY: y, from, offset: from, y, time, speed: 0, moved: false }
    dragged.current = false
    hold(from)
  }

  function hold(offset: number) {
    sheet.current!.style.transition = 'none'
    sheet.current!.style.transform = `translateY(${offset}px)`
  }

  function letGo() {
    sheet.current!.style.transition = ''
    sheet.current!.style.transform = ''
  }

  function onPointerMove(event: PointerEvent) {
    const held = drag.current
    if (held?.pointerId !== event.pointerId) return
    const y = event.clientY
    const offset = held.from + y - held.startY
    held.speed = (y - held.y) / Math.max(event.timeStamp - held.time, 1)
    held.y = y
    held.time = event.timeStamp
    held.moved ||= Math.abs(y - held.startY) > TAP
    held.offset = offset
    hold(offset < 0 ? offset / 4 : Math.min(offset, travel()))
  }

  function onPointerUp(event: PointerEvent) {
    const held = drag.current
    if (held?.pointerId !== event.pointerId) return
    drag.current = null
    dragged.current = held.moved
    // A finger that stopped before it lifted is not a flick.
    const speed = event.timeStamp - held.time < 60 ? held.speed : 0
    if (held.moved) setOpen(restsOpen(held.offset, speed, travel()))
    letGo()
  }

  return (
    <section
      ref={sheet}
      aria-label="Comments"
      className="material absolute inset-x-0 bottom-0 flex flex-col rounded-b-none transition-transform duration-[360ms] ease-[cubic-bezier(.32,.72,0,1)] data-[open=false]:[transform:translateY(calc(100%-68px))] motion-reduce:transition-none"
      data-open={open}
      style={{ height: SHEET_HEIGHT }}
    >
      <button
        type="button"
        aria-expanded={open}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={() => {
          if (!dragged.current) setOpen(!open)
          dragged.current = false
        }}
        className="grid h-[68px] shrink-0 cursor-grab touch-none content-center justify-items-center rounded-t-lg px-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span aria-hidden className="mb-1.5 h-[5px] w-9 rounded-full bg-input" />
        <span className="text-[15px] font-semibold">Comments ({comments.data?.length ?? 0})</span>
        <span className="text-xs text-muted-foreground">Viewing only on phones</span>
      </button>
      <div
        data-scroll
        inert={!open}
        className="flex-1 overflow-auto overscroll-contain px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        <CommentList emptyHint="Comments from the team will show here.">
          {(comment) => (
            <CommentRow
              key={comment.id}
              comment={comment}
              selection={selection?.id === comment.id ? selection : null}
              onShow={() => {
                showComment(comment, true)
                setOpen(false)
              }}
            />
          )}
        </CommentList>
      </div>
    </section>
  )
}
