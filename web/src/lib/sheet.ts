/** How far a flick carries the sheet, in milliseconds of its speed. */
const CARRY = 300

/**
 * Whether a sheet that is let go should open. `offset` is how far down it is, from 0 when open
 * to `travel` when closed. `speed` is in pixels a millisecond, and down is positive.
 */
export function restsOpen(offset: number, speed: number, travel: number) {
  return offset + speed * CARRY < travel / 2
}

/** How much an open sheet covers, on a screen of this height. The same as the class of CommentSheet. */
export const openSheetInset = (height: number) => Math.min(520, height * 0.6)
