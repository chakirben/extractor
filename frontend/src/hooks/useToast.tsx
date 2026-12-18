import { CheckCircle2, AlertCircle, Info } from 'lucide-react'
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

type Kind = 'success' | 'error' | 'info'
interface Toast { id: number; kind: Kind; text: string }

const ToastCtx = createContext<(text: string, kind?: Kind) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const next = useRef(1)
  const push = useCallback((text: string, kind: Kind = 'info') => {
    const id = next.current++
    setToasts((t) => [...t.slice(-3), { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 2400)
  }, [])
  const icon = { success: CheckCircle2, error: AlertCircle, info: Info }
  const color = { success: 'text-emerald-600', error: 'text-red-600', info: 'text-neutral-500' }
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2" aria-live="polite">
        {toasts.map((t) => {
          const Icon = icon[t.kind]
          return (
            <div key={t.id} className="pointer-events-auto flex max-w-sm items-start gap-2 rounded-lg border border-neutral-200 bg-white px-3.5 py-2.5 text-sm shadow-lg shadow-neutral-900/5">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color[t.kind]}`} />
              <span className="text-neutral-800">{t.text}</span>
            </div>
          )
        })}
      </div>
    </ToastCtx.Provider>
  )
}

export const useToast = () => useContext(ToastCtx)
