import { CLIENT_WTT_API_BASE } from './base-url'
import { responseErrorMessage } from './agent-operation'

// A stalled body can block SWR revalidation just like a stalled connection.
// This is intentionally GET-only: never replay a message or a tool action.
export async function readFeed<T = Awaited<ReturnType<Response['json']>>>(path: string, token?: string, signal?: AbortSignal): Promise<T> {
  if (!token) throw new Error('Missing feed session')
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    if (signal?.aborted) throw new DOMException('Canceled', 'AbortError')
    signal?.addEventListener('abort', cancel)
    const timer = setTimeout(cancel, attempt ? 15000 : 8000)
    let response: Response | undefined
    try {
      response = await fetch(CLIENT_WTT_API_BASE + path, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        throw new Error(responseErrorMessage(payload, `HTTP ${response.status}`))
      }
      return await response.json()
    } catch (error) {
      const transient = response && !response.ok
        ? [502, 503, 504].includes(response.status)
        : controller.signal.aborted || error instanceof TypeError
      if (attempt || !transient || signal?.aborted || navigator.onLine === false) throw error
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
    }
    await new Promise(resolve => setTimeout(resolve, 300))
  }
}
