import { Cloud, CloudOff, RefreshCw, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { cx } from '../../components/ui'
import { useNow } from '../../db/hooks'
import { useSyncState } from '../../sync/controller'
import { needsAttention, whenText, worstSource } from '../status/health'
import { usePendingRecords, useSourceHealth } from '../status/useSourceHealth'

function Line({ icon, children, className }: { icon: ReactNode; children: ReactNode; className?: string }) {
  return <span className={cx('flex items-center gap-1.5', className)}>{icon}<span className="min-w-0">{children}</span></span>
}

interface SyncView {
  icon: ReactNode
  text: string
  className: string
  detail?: string
}

/** What the sync is doing, as an icon and a sentence, with the day of the last success. */
function useSyncView(size = 14): SyncView {
  const sync = useSyncState()
  const pending = usePendingRecords()
  const now = useNow(60_000).getTime()
  const pendingText = pending > 0 ? ` · ${pending} pendente${pending > 1 ? 's' : ''}` : ''

  if (!sync.configured) return { icon: <CloudOff size={size} />, text: 'Só neste aparelho', className: 'text-muted' }
  if (sync.expired) return { icon: <TriangleAlert size={size} />, text: 'Sua sessão expirou. Entre de novo.', className: 'text-critical' }
  if (!sync.email) return { icon: <CloudOff size={size} />, text: 'Sincronização desligada', className: 'text-muted' }

  switch (sync.phase) {
    case 'syncing':
      return { icon: <RefreshCw size={size} className="animate-spin" />, text: 'Sincronizando…', className: 'text-ink-2' }
    case 'offline':
      return { icon: <CloudOff size={size} />, text: `Sem internet${pendingText}`, className: 'text-ink-2' }
    case 'error':
      return {
        icon: <TriangleAlert size={size} />,
        text: sync.error ?? 'Erro ao sincronizar.',
        className: 'text-critical',
        detail: sync.errorDetail,
      }
    default:
      return {
        icon: <Cloud size={size} />,
        text: `${sync.lastOkAt ? `Sincronizado ${whenText(sync.lastOkAt, now)}` : 'Conectado'}${pendingText}`,
        className: 'text-ink-2',
      }
  }
}

/** The sync's own state in one line (inside the sync's card), with the day of the last success. */
export function SyncLine() {
  const { icon, text, className, detail } = useSyncView()
  if (!detail) return <Line icon={icon} className={className}>{text}</Line>
  return (
    <span className="block">
      <Line icon={icon} className={className}>{text}</Line>
      <span className="mt-0.5 block text-xs break-words text-muted">{detail}</span>
    </span>
  )
}

/** Lowercases the first letter, for the text after "Garmin: ". */
const continued = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/**
 * The bottom of the computer's menu, a link to "Estado das fontes": the source that needs a look (a warning,
 * "Garmin: a última busca falhou"), or the sync's own state when all is well. On a wide window, the icon with
 * the sentence beside it; on a narrower one the icon alone, the sentence on hover and for screen readers.
 */
export function SyncStatus() {
  const worst = worstSource(useSourceHealth())
  const sync = useSyncView(18)
  const attention = worst && needsAttention(worst.level)
  const text = attention ? `${worst.name}: ${continued(worst.text)}` : sync.detail ? `${sync.text}\n${sync.detail}` : sync.text
  const className = attention ? (worst.level === 'error' ? 'text-critical' : 'text-(--tone-habits)') : sync.className
  return (
    <Link
      to="/ajustes?secao=estado"
      title={text}
      className={cx(
        'relative flex size-11 shrink-0 items-center justify-center rounded-[10px] transition hover:bg-surface xl:h-9 xl:w-full xl:justify-start xl:gap-3 xl:px-3',
        className,
      )}
    >
      <span className="flex shrink-0">{attention ? <TriangleAlert size={18} /> : sync.icon}</span>
      <span className="sr-only xl:hidden">{text}</span>
      <span className="hidden min-w-0 truncate text-xs xl:block">{text}</span>
    </Link>
  )
}
