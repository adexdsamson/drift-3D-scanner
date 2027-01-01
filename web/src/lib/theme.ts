import { useSyncExternalStore } from 'react'

const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)')

/** Keep the `dark` class the same as the system setting. Call once, before the first render. */
export function followSystemTheme() {
  const query = systemDark()
  const apply = () => document.documentElement.classList.toggle('dark', query.matches)
  apply()
  query.addEventListener('change', apply)
}

function subscribe(onChange: () => void) {
  const query = systemDark()
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** The value of a theme variable such as `--muted-foreground`, for use where CSS can't reach. */
export function useThemeColour(name: string) {
  return useSyncExternalStore(subscribe, () =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
  )
}
