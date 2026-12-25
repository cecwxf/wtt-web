import { CLIENT_WTT_API_BASE } from '@/lib/api/base-url'
import type { AgentOperationType, AgentOperationJob } from '@/components/ui/topic-column'

export function responseErrorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === 'object') {
    const detail = (data as { detail?: unknown; message?: unknown }).detail ?? (data as { message?: unknown }).message
    if (detail) return formatErrorDetail(detail, fallback)
  }
  return fallback
}

function formatErrorDetail(value: unknown, fallback = 'Unknown error'): string {
  if (value == null || value === '') return fallback
  if (typeof value === 'string') return value
  if (value instanceof Error) return value.message || fallback
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    const parts = value.map((item) => formatErrorDetail(item, '')).filter(Boolean)
    return parts.join('\n') || fallback
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const nested = record.message ?? record.detail ?? record.error ?? record.reason
    if (nested) return formatErrorDetail(nested, fallback)
    try {
      return JSON.stringify(value)
    } catch {
      return fallback
    }
  }
  return fallback
}

export function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function fetchJsonWithTimeout(input: string, init: RequestInit, timeoutMs = 25_000): Promise<{ response: Response; data: unknown }> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(input, { ...init, signal: controller.signal })
    const data = await response.json().catch(() => ({}))
    return { response, data }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`)
    }
    throw error
  } finally {
    window.clearTimeout(timer)
  }
}

function isRetryableOperationStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504
}

function isRetryableOperationError(error: unknown): boolean {
  if (error instanceof Error) {
    const message = error.message.toLowerCase()
    return message.includes('timed out') || message.includes('failed to fetch') || message.includes('network')
  }
  return false
}

export function newClientOperationId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`
  }
}

export async function runAgentOperation(
  token: string,
  operationType: AgentOperationType,
  payload: Record<string, unknown>,
  idempotencyKey?: string,
  onProgress?: (job: AgentOperationJob) => void,
): Promise<AgentOperationJob> {

  let createRes: Response | null = null
  let createData: unknown = null
  let lastCreateError: unknown = null
  const operationBody = JSON.stringify({
    operation_type: operationType,
    idempotency_key: idempotencyKey,
    payload,
  })

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await fetchJsonWithTimeout(`${CLIENT_WTT_API_BASE}/agent-operations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: operationBody,
      })
      createRes = result.response
      createData = result.data
      if (createRes.ok || !isRetryableOperationStatus(createRes.status) || attempt === 2) {
        break
      }
    } catch (error) {
      lastCreateError = error
      if (!isRetryableOperationError(error) || attempt === 2) {
        throw error
      }
    }
    await delay(650 * (attempt + 1))
  }

  if (!createRes) {
    if (lastCreateError instanceof Error) throw lastCreateError
    throw new Error('Agent operation request failed')
  }
  if (!createRes.ok) {
    throw new Error(responseErrorMessage(createData, `Agent operation failed (${createRes.status})`))
  }
  const jobId = String((createData as AgentOperationJob).job_id || '').trim()
  if (!jobId) throw new Error('Agent operation did not return a job id')
  let job = createData as AgentOperationJob
  onProgress?.(job)
  const startedAt = Date.now()
  while (Date.now() - startedAt < 240_000) {
    const status = String(job.status || '').toLowerCase()
    if (status === 'succeeded') return job
    if (status === 'failed' || status === 'timeout' || status === 'cancelled') {
      throw new Error(job.error_message || `Agent operation ${status}`)
    }
    await delay(1500)
    const { response: pollRes, data: pollData } = await fetchJsonWithTimeout(`${CLIENT_WTT_API_BASE}/agent-operations/${encodeURIComponent(jobId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
    if (!pollRes.ok) {
      throw new Error(responseErrorMessage(pollData, `Agent operation polling failed (${pollRes.status})`))
    }
    job = pollData as AgentOperationJob
    onProgress?.(job)
  }
  throw new Error('Agent operation is still running; refresh the Agent list to check progress.')
}
