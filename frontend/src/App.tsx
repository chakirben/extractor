import { Aperture, Download, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, pollJob, uploadVideo } from './api/client'
import type { ProjectInfo } from './api/types'
import { ImportScreen, type ImportProgress } from './components/ImportScreen'
import { Workspace } from './components/Workspace'
import { useToast } from './hooks/useToast'

export default function App() {
  const [project, setProject] = useState<ProjectInfo | null>(null)
  const [busy, setBusy] = useState<ImportProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ytdlp, setYtdlp] = useState<boolean | null>(null)
  const toast = useToast()
  const gen = useRef(0) // bumps on every new import / cancel so stale pollers are ignored
  const abort = useRef<AbortController | null>(null)
  const jobId = useRef<string | null>(null)

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setYtdlp(Boolean(h.ytdlp)))
      .catch(() => setError('Cannot reach the backend server. Start it and reload the page.'))
  }, [])

  // Free server-side temp files when the tab is closed.
  useEffect(() => {
    if (!project) return
    const onUnload = () => api.closeProjectBeacon(project.id)
    window.addEventListener('pagehide', onUnload)
    return () => window.removeEventListener('pagehide', onUnload)
  }, [project])

  const follow = useCallback(async (id: string, my: number) => {
    jobId.current = id
    const job = await pollJob<ProjectInfo>(id, (j) => {
      if (gen.current === my) setBusy({ stage: 'job', fraction: j.progress, message: j.message || 'Processing…', job: j })
    })
    if (gen.current !== my) return
    setBusy(null)
    jobId.current = null
    if (job.status === 'done' && job.result) {
      setProject(job.result)
      document.title = `${job.result.name} · Frame Extractor`
    } else if (job.status === 'error') setError(job.error ?? 'Import failed.')
  }, [])

  const importFile = async (file: File) => {
    const my = ++gen.current
    setError(null)
    abort.current = new AbortController()
    setBusy({ stage: 'upload', fraction: 0, message: `Uploading ${file.name}` })
    try {
      const { jobId } = await uploadVideo(
        file,
        (f) => gen.current === my && setBusy({ stage: 'upload', fraction: f, message: `Uploading ${file.name}` }),
        abort.current.signal,
      )
      if (gen.current !== my) return
      await follow(jobId, my)
    } catch (e) {
      if (gen.current !== my) return
      setBusy(null)
      setError(e instanceof ApiError ? e.message : 'Upload failed.')
    }
  }

  const importUrl = async (url: string) => {
    const my = ++gen.current
    setError(null)
    setBusy({ stage: 'job', fraction: 0, message: 'Contacting video source' })
    try {
      const { jobId } = await api.importUrl(url)
      if (gen.current !== my) return
      await follow(jobId, my)
    } catch (e) {
      if (gen.current !== my) return
      setBusy(null)
      setError(e instanceof ApiError ? e.message : 'Import failed.')
    }
  }

  const cancelImport = () => {
    gen.current++
    abort.current?.abort()
    if (jobId.current) void api.cancelJob(jobId.current).catch(() => {})
    jobId.current = null
    setBusy(null)
  }

  const reset = async () => {
    if (!project) return
    if (!window.confirm('Start over with a new video? All extracted frames will be removed.')) return
    const id = project.id
    setProject(null)
    document.title = 'Frame Extractor'
    await api.deleteProject(id).catch(() => toast('Could not clean up the previous project.', 'error'))
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-[1600px] items-center gap-4 px-6">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-900">
              <Aperture className="h-4 w-4 text-white" />
            </div>
            <span className="text-sm font-semibold tracking-tight">Frame Extractor</span>
          </div>
          {project && (
            <>
              <div className="h-5 w-px bg-neutral-200" />
              <span className="min-w-0 truncate text-sm text-neutral-600" title={project.name}>
                {project.name}
              </span>
              <a
                className="btn btn-sm ml-auto"
                href={`${project.videoUrl}?download=1`}
                download
                title="Download the full video, with sound"
              >
                <Download className="h-3.5 w-3.5" /> Download video
              </a>
              <button className="btn btn-sm" onClick={() => void reset()}>
                <RotateCcw className="h-3.5 w-3.5" /> New video
              </button>
            </>
          )}
        </div>
      </header>

      {project ? (
        <Workspace key={project.id} project={project} />
      ) : (
        <ImportScreen
          busy={busy}
          error={error}
          ytdlpAvailable={ytdlp}
          onFile={(f) => void importFile(f)}
          onUrl={(u) => void importUrl(u)}
          onCancel={cancelImport}
          onError={setError}
        />
      )}
    </div>
  )
}
