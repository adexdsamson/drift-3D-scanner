/** A short time for a comment: the hour today, "Yesterday", or the date. */
export function when(iso: string, now = new Date()) {
  const date = new Date(iso)
  const daysAgo = (days: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime()
  if (date.getTime() >= daysAgo(0)) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
  if (date.getTime() >= daysAgo(1)) return 'Yesterday'
  const sameYear = date.getFullYear() === now.getFullYear()
  return date.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  })
}
