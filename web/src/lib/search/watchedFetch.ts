/** The same as `plain`, and calls `onArrived` each time a part of an answer comes in. */
export const watchedFetch =
  (plain: typeof fetch, onArrived: () => void): typeof fetch =>
  async (...request) => {
    const response = await plain(...request)
    onArrived()
    if (!response.body) return response
    const watched = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(part, out) {
        onArrived()
        out.enqueue(part)
      },
    })
    const { status, statusText, headers } = response
    return new Response(response.body.pipeThrough(watched), { status, statusText, headers })
  }
