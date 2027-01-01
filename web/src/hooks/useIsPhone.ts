import { useSyncExternalStore } from 'react'

// Narrow windows too. The second part is a phone on its side.
const phone = () =>
  window.matchMedia('(max-width: 759px), (pointer: coarse) and (max-height: 500px)')

function subscribe(onChange: () => void) {
  const query = phone()
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** Phones are for viewing only. */
export function useIsPhone() {
  return useSyncExternalStore(subscribe, () => phone().matches)
}
