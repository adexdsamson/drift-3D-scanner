/** How far a flick carries the sheet, in milliseconds of its speed. */
const CARRY = 300

/**
 * Whether a sheet that is let go should open. `offset` is how far down it is, from 0 when open
 * to `travel` when closed. `speed` is in pixels a millisecond, and down is positive.
 */
export function restsOpen(offset: number, speed: number, travel: number) {
  return offset + speed * CARRY < travel / 2
}

const MAX_HEIGHT = 520
const SHARE = 0.6

/** The height of an open sheet, for CSS. */
export const SHEET_HEIGHT = `min(${MAX_HEIGHT}px, ${SHARE * 100}dvh)`

/** The same in pixels, on a screen of this height. */
export const openSheetInset = (height: number) => Math.min(MAX_HEIGHT, height * SHARE)
