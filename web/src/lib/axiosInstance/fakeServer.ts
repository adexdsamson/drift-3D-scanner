import axios, { AxiosError, type AxiosAdapter } from 'axios'

export type Call = { method: string; url: string; body?: unknown; token?: string }
type Answer = [status: number, data?: unknown]

const MOST_CALLS = 200

/** For tests. Answers every axios call. `null` is a server that can't be reached. */
export function fakeServer(answer: (call: Call) => Answer | null | Promise<Answer | null>) {
  const calls: Call[] = []
  const adapter: AxiosAdapter = async (config) => {
    const call: Call = {
      method: config.method!.toUpperCase(),
      url: config.url!,
      body: config.data === undefined ? undefined : JSON.parse(config.data as string),
      token: config.headers.get('Authorization')?.toString().replace('Bearer ', ''),
    }
    calls.push(call)
    // So that a call that is repeated without end fails its test, and does not hang it.
    if (calls.length > MOST_CALLS) throw new Error(`More than ${MOST_CALLS} calls`)
    const answered = await answer(call)
    if (!answered) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
    const [status, data] = answered
    const response = { status, data, statusText: '', headers: {}, config }
    if (status >= 400) throw new AxiosError('Refused', undefined, config, null, response)
    return response
  }
  axios.defaults.adapter = adapter
  return {
    calls,
    adapter,
    count: (method: string, url: string) =>
      calls.filter((c) => c.method === method && c.url === url).length,
  }
}
