/**
 * Scrolls the `data-scroll` element around `row` until the row shows, by as little as possible.
 * `scrollIntoView` would also scroll everything outside it, and so move the whole app.
 */
export function scrollToRow(row: HTMLElement) {
  const list = row.closest('[data-scroll]')
  if (!list) return
  const { top, bottom } = row.getBoundingClientRect()
  const view = list.getBoundingClientRect()
  if (top < view.top) list.scrollTop += top - view.top
  else if (bottom > view.bottom) list.scrollTop += Math.min(bottom - view.bottom, top - view.top)
}
