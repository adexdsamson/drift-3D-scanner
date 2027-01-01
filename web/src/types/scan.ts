/** Add `offset` to a position to get the coordinates in the file. */
export type Scan = {
  positions: Float32Array
  colors?: Uint8Array
  count: number
  offset: [number, number, number]
}
