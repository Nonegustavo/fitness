import { useCallback, useEffect, useState } from 'react'
import { useToast } from '../components/Toast'
import { cx } from '../components/ui'
import type { DayKey } from '../lib/dates'
import { cachedDay, PanelError, readDay, rememberDay, toggleBullet } from './remote'
import { APP_NAMES } from './shortcuts'
import { Sign } from './Sign'
import { canToggle, dayLines, signShape, toggledBullet, type BulletRow } from './tasks'
import { Widget } from './Widget'

/** "3 abertas"; nothing without tasks. */
function openText(rows: BulletRow[]): string | undefined {
  const tasks = rows.filter((row) => row.data.type === 'task' && (row.data.status === 'open' || row.data.status === 'done'))
  if (tasks.length === 0) return undefined
  const open = tasks.filter((row) => row.data.status === 'open').length
  return open === 0 ? 'tudo feito' : open === 1 ? '1 aberta' : `${open} abertas`
}

/**
 * Today's page of NoneTask, drawn as its Hoje screen draws it: the dotted page, one bullet per line of
 * the grid. A tap on a task's sign marks it done or open again; new bullets are added in NoneTask.
 */
export function TasksWidget({ today, opening, onOpenApp }: { today: DayKey; opening: number; onOpenApp: () => void }) {
  const toast = useToast()
  // What was read last time shows at once; the server's answer replaces it.
  const [rows, setRows] = useState<BulletRow[] | undefined>(() => cachedDay(today))
  const [error, setError] = useState<string>()

  const load = useCallback(async () => {
    try {
      const fresh = await readDay(today)
      setRows(fresh)
      rememberDay(today, fresh)
      setError(undefined)
    } catch (failure) {
      const message = failure instanceof PanelError ? failure.message : 'Não foi possível ler as tarefas agora.'
      // With the last list on screen, the failure doesn't hide it.
      if (cachedDay(today)) toast({ message })
      else setError(message)
    }
  }, [today, toast])

  // Every change here goes to the kept list too.
  useEffect(() => {
    if (rows) rememberDay(today, rows)
  }, [today, rows])

  // At each opening of the panel.
  useEffect(() => {
    void load()
  }, [load, opening])

  // Marked at once; back to how it was if the server doesn't take it.
  const toggle = async (row: BulletRow) => {
    const put = (next: BulletRow) => setRows((current) => current?.map((other) => (other.id === next.id ? next : other)))
    put({ ...row, data: toggledBullet(row, Date.now()).data })
    try {
      put(await toggleBullet(row))
    } catch (failure) {
      put(row)
      toast({ message: failure instanceof PanelError ? failure.message : 'Não foi possível marcar agora.' })
    }
  }

  const lines = rows && dayLines(rows)
  return (
    <Widget id="tasks" summary={rows && openText(rows)}>
      {error && <p className="text-sm text-ink-2">{error}</p>}
      {!error && !lines && <p className="text-sm text-muted">Carregando…</p>}
      {lines && lines.length === 0 && <p className="text-sm text-muted">Nada anotado para hoje ainda.</p>}
      {lines && lines.length > 0 && (
        <div className="bj-paper">
          <ul>
            {lines.map(({ row, depth }) => {
              const { data } = row
              const closed = data.status !== 'open' && data.type === 'task'
              const shape = signShape(data)
              return (
                <li key={row.id} className="bj-line flex items-start" style={{ paddingLeft: `calc(var(--bj-g) * ${depth})` }}>
                  {canToggle(data) ? (
                    <button
                      type="button"
                      onClick={() => void toggle(row)}
                      aria-label={data.status === 'done' ? `Reabrir: ${data.text}` : `Concluir: ${data.text}`}
                      className="bj-cell rounded-md text-accent-ink active:bg-surface-2"
                    >
                      <Sign shape={shape} />
                    </button>
                  ) : (
                    <span className={cx('bj-cell', closed ? 'text-muted' : 'text-ink-2')}>
                      <Sign shape={shape} />
                    </span>
                  )}
                  <span
                    className={cx(
                      'bj-line min-w-0 flex-1 text-left',
                      closed && 'text-muted',
                      data.status === 'cancelled' && 'line-through',
                      !closed && data.type === 'note' && 'text-ink-2',
                    )}
                  >
                    {data.priority && <span className="mr-1 font-semibold text-accent-ink">*</span>}
                    {data.inspiration && <span className="mr-1 font-semibold text-accent-ink">!</span>}
                    {data.time && <span className="mr-1.5 text-sm text-ink-2 tabular-nums">{data.time}</span>}
                    {data.text}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <button type="button" className="mt-2 text-xs font-medium text-accent-ink" onClick={onOpenApp}>
        Abrir o {APP_NAMES.task}
      </button>
    </Widget>
  )
}
