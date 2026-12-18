import { useCallback, useEffect, useState } from 'react'
import { useToast } from '../components/Toast'
import { cx } from '../components/ui'
import type { DayKey } from '../lib/dates'
import { cachedDay, PanelError, readDay, rememberDay, toggleBullet } from './remote'
import { APP_NAMES } from './shortcuts'
import { Sign } from './Sign'
import { setHideDone, useHideDone, useRowSnap } from './gridLines'
import { bulletMarks, canToggle, dayLines, hideDoneLines, signShape, toggledBullet, type BulletRow } from './tasks'
import { FOOT_ACTION, Widget, WidgetFoot } from './Widget'

/** "3 abertas"; nothing without tasks. */
function openText(rows: BulletRow[]): string | undefined {
  const tasks = rows.filter((row) => row.data.type === 'task' && (row.data.status === 'open' || row.data.status === 'done'))
  if (tasks.length === 0) return undefined
  const open = tasks.filter((row) => row.data.status === 'open').length
  return open === 0 ? 'tudo feito' : open === 1 ? '1 aberta' : `${open} abertas`
}

/**
 * Today's page of NoneTask, drawn as its Hoje screen draws it: the dotted page, one bullet per line of
 * the grid. A tap on a task's or an event's sign marks it done or open again; new bullets are added in
 * NoneTask. Done ones can be left off.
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

  const hideDone = useHideDone()
  const all = rows && dayLines(rows)
  const lines = all && (hideDone ? hideDoneLines(all) : all)
  // The first column is for the signifiers (* ! …): kept only when a line has one, so the signs start at the edge.
  const marked = !!lines?.some(({ row }) => bulletMarks(row.data).length > 0)
  return (
    <Widget id="tasks" summary={rows && openText(rows)}>
      {error && <p className="text-sm text-ink-2">{error}</p>}
      {!error && !lines && <p className="text-sm text-muted">Carregando…</p>}
      {lines && lines.length === 0 && (
        <p className="text-sm text-muted">{all && all.length > 0 ? 'Tudo concluído por hoje.' : 'Nada anotado para hoje ainda.'}</p>
      )}
      {lines && lines.length > 0 && (
        // A little wider than the widget's text, so the lines start nearer its left edge.
        <div className="bj-paper -mx-2">
          <ul>
            {lines.map(({ row, depth }) => (
              <TaskLine key={row.id} row={row} depth={depth} marked={marked} onToggle={() => void toggle(row)} />
            ))}
          </ul>
        </div>
      )}
      <WidgetFoot>
        <button type="button" className={cx(FOOT_ACTION, 'text-accent-ink')} onClick={onOpenApp}>
          <span className="truncate">Abrir o {APP_NAMES.task}</span>
        </button>
        <button type="button" aria-pressed={hideDone} className={cx(FOOT_ACTION, 'text-ink-2')} onClick={() => setHideDone(!hideDone)}>
          <span className="truncate">{hideDone ? 'Mostrar concluídas' : 'Ocultar concluídas'}</span>
        </button>
      </WidgetFoot>
    </Widget>
  )
}

/** One bullet: its sign (a tap checks a task or an event), its time and text; a whole number of squares tall. */
function TaskLine({ row, depth, marked, onToggle }: { row: BulletRow; depth: number; marked: boolean; onToggle: () => void }) {
  const { row: line, content } = useRowSnap<HTMLLIElement, HTMLSpanElement>()
  const { data } = row
  const closed = data.status !== 'open'
  const shape = signShape(data)
  const marks = bulletMarks(data)
  return (
    <li ref={line} className="bj-line relative flex items-start" style={{ paddingLeft: `calc(var(--bj-g) * ${depth + (marked ? 1 : 0)})` }}>
      {/* The signifiers (* ! and the others) in the square before the sign, as NoneTask writes them: the first column is kept for them when any line has one. */}
      {marks.length > 0 && (
        <span
          aria-label={`Sinais: ${marks.join(' ')}`}
          className="bj-cell absolute top-0 flex items-center justify-center font-semibold text-accent-ink"
          style={{ left: `calc(var(--bj-g) * ${depth})` }}
        >
          <span
            className={cx(
              'leading-none whitespace-nowrap',
              marks.length === 1 ? 'text-base' : marks.length === 2 ? 'text-xs tracking-tighter' : 'text-[10px] tracking-tighter',
            )}
          >
            {marks.length > 3 ? `${marks.slice(0, 2).join('')}…` : marks.join('')}
          </span>
        </span>
      )}
      {canToggle(data) ? (
        <button
          type="button"
          onClick={onToggle}
          aria-label={data.status === 'done' ? `Reabrir: ${data.text}` : `Concluir: ${data.text}`}
          className={cx('bj-cell rounded-md active:bg-surface-2', closed ? 'text-muted' : 'text-accent-ink')}
        >
          <Sign shape={shape} />
        </button>
      ) : (
        <span className={cx('bj-cell', closed ? 'text-muted' : data.type === 'note' ? 'text-ink-2' : 'text-accent-ink')}>
          <Sign shape={shape} />
        </span>
      )}
      <span
        ref={content}
        className={cx(
          'bj-line min-w-0 flex-1 text-left',
          closed && 'text-muted',
          data.status === 'cancelled' && 'line-through',
          !closed && data.type === 'note' && 'text-ink-2',
        )}
      >
        {data.time && <span className="mr-1.5 text-sm text-ink-2 tabular-nums">{data.time}</span>}
        {data.text}
      </span>
    </li>
  )
}
