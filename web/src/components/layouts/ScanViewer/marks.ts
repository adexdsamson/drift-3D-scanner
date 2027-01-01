import { createContext } from 'react'
import type { Vec3 } from '@/types/scan'

/** The elements that follow a point of the scan, with the point in file coordinates. */
export type Marks = Map<HTMLElement, Vec3>

export const MarksContext = createContext<Marks | null>(null)
