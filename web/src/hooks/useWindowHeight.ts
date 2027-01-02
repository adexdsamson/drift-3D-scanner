import { useSyncExternalStore } from 'react'

function onResize(onChange: () => void) {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

export function useWindowHeight() {
  return useSyncExternalStore(onResize, () => window.innerHeight)
}
