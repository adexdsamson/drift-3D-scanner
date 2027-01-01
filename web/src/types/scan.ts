export type Vec3 = [number, number, number]

/** Where the camera is and what it looks at. */
export type CameraPose = { position: Vec3; target: Vec3 }

/** Add `offset` to a position to get the coordinates in the file. */
export type Scan = {
  positions: Float32Array
  colors?: Uint8Array
  count: number
  offset: Vec3
}
