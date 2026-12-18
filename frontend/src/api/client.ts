import type { BulkRequest, FrameItem, Job } from './types'

export class ApiError extends Error {}

async function parse<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T
  let detail = `Request failed (${res.status})`
  try {
    const body = await res.json()
    if (typeof body?.detail === 'string') detail = body.detail
    else if (Array.isArray(body?.detail)) detail = 'Some of the values entered are invalid.'
  } catch {
    if (res.status === 502 || res.status === 504) detail = 'The backend server is not reachable.'
  }
  throw new ApiError(detail)
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch {
    throw new ApiError('Cannot reach the backend server. Is it running?')
  }
  return parse<T>(res)
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export interface StartedImport {
  jobId: string
  projectId: string
}

/** Upload with XHR so we can report upload progress for large files. */
export function uploadVideo(
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<StartedImport> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const form = new FormData()
    form.append('file', file)
    xhr.open('POST', '/api/projects/upload')
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
    xhr.onload = () => {
      const res = new Response(xhr.responseText, { status: xhr.status, headers: { 'Content-Type': 'application/json' } })
      parse<StartedImport>(res).then(resolve, reject)
    }
    xhr.onerror = () => reject(new ApiError('Upload failed. Is the backend server running?'))
    xhr.onabort = () => reject(new ApiError('Upload cancelled.'))
    signal?.addEventListener('abort', () => xhr.abort())
    xhr.send(form)
  })
}

export const api = {
  importUrl: (url: string) => request<StartedImport>('/api/projects/url', json({ url })),
  getJob: <T>(id: string) => request<Job<T>>(`/api/jobs/${id}`),
  cancelJob: (id: string) => request<Job>(`/api/jobs/${id}/cancel`, { method: 'POST' }),
  deleteProject: (pid: string) => request<{ ok: boolean }>(`/api/projects/${pid}`, { method: 'DELETE' }),
  closeProjectBeacon: (pid: string) => navigator.sendBeacon?.(`/api/projects/${pid}/close`),
  startBulk: (pid: string, body: BulkRequest) => request<{ jobId: string }>(`/api/projects/${pid}/bulk`, json(body)),
  uploadFrame: (pid: string, blob: Blob, timestamp: number) => {
    const form = new FormData()
    form.append('file', blob, blob.type === 'image/png' ? 'frame.png' : 'frame.jpg')
    form.append('timestamp', String(timestamp))
    return request<FrameItem>(`/api/projects/${pid}/frames`, { method: 'POST', body: form })
  },
  /** Lossless, colour-exact frame extracted by FFmpeg on the backend. */
  extractExact: (pid: string, body: { timestamp: number; last?: boolean; format: 'jpg' | 'png'; quality?: number }) =>
    request<FrameItem>(`/api/projects/${pid}/frames/exact`, json(body)),
  deleteFrames: (pid: string, ids: string[]) =>
    request<{ deleted: number }>(`/api/projects/${pid}/frames/delete`, json({ ids })),
  clearFrames: (pid: string) => request<{ deleted: number }>(`/api/projects/${pid}/frames/clear`, { method: 'POST' }),
  async downloadZip(pid: string, ids: string[]): Promise<{ blob: Blob; filename: string }> {
    let res: Response
    try {
      res = await fetch(`/api/projects/${pid}/zip`, json({ ids }))
    } catch {
      throw new ApiError('Cannot reach the backend server.')
    }
    if (!res.ok) await parse(res)
    const cd = res.headers.get('Content-Disposition') ?? ''
    const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)
    return { blob: await res.blob(), filename: match ? decodeURIComponent(match[1]) : 'frames.zip' }
  },
}

/** Poll a job until it finishes. Resolves with the final job (done / error / cancelled). */
export async function pollJob<T>(
  jobId: string,
  onUpdate: (job: Job<T>) => void,
  intervalMs = 300,
): Promise<Job<T>> {
  for (;;) {
    const job = await api.getJob<T>(jobId)
    onUpdate(job)
    if (job.status !== 'running') return job
    await new Promise((r) => setTimeout(r, intervalMs))
  }
}
