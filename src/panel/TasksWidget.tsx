import { Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useToast } from '../components/Toast'
import { cx } from '../components/ui'
import type { DayKey } from '../lib/dates'
import { addBullet, cachedDay, PanelError, readDay, rememberDay, toggleBullet } from './remote'
import { APP_NAMES } from './shortcuts'
import { bulletSign, canToggle, dayLines, parseQuick, toggledBullet, type BulletRow } from './tasks'
import { Widget } from './Widget'

/** "3 abertas"; nothing without tasks. */
function openText(rows: BulletRow[]): string | undefined {
  const tasks = rows.filter((row) => row.data.type === 'task' && (row.data.status === 'open' || row.data.status === 'done'))
  if (tasks.length === 0) return undefined
  const open = tasks.filter((row) => row.data.status === 'open').length
  return open === 0 ? 'tudo feito' : open === 1 ? '1 aberta' : `${open} abertas`
}

/** Today's page of NoneTask: read and written straight on the server (remote.ts). */
export function TasksWidget({ today, opening, onOpenApp }: { today: DayKey; opening: number; onOpenApp: () => void }) {
  const toast = useToast()
  // What was read last time shows at once; the server's answer replaces it.
  const [rows, setRows] = useState<BulletRow[] | undefined>(() => cachedDay(today))
  const [error, setError] = useState<string>()
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)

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

  const add = async (event: FormEvent) => {
    event.preventDefault()
    const quick = parseQuick(text)
    if (!quick || !rows || saving) return
    setSaving(true)
    try {
      const row = await addBullet(today, quick, rows)
      setRows((current) => [...(current ?? []), row])
      setText('')
    } catch (failure) {
      toast({ message: failure instanceof PanelError ? failure.message : 'Não foi possível anotar agora.' })
    } finally {
      setSaving(false)
      input.current?.focus()
    }
  }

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
        <ul className="space-y-0.5">
          {lines.map(({ row, depth }) => {
            const { data } = row
            const closed = data.status !== 'open' && data.type === 'task'
            const toggleable = canToggle(data)
            return (
              <li key={row.id} style={{ paddingLeft: `${depth * 1.25}rem` }}>
                <button
                  type="button"
                  disabled={!toggleable}
                  onClick={() => void toggle(row)}
                  aria-label={toggleable ? (data.status === 'done' ? `Reabrir: ${data.text}` : `Concluir: ${data.text}`) : undefined}
                  className="flex w-full items-start gap-2 rounded-lg px-1 py-1.5 text-left text-sm active:bg-surface-2 disabled:active:bg-transparent"
                >
                  <span aria-hidden className="w-4 shrink-0 text-center font-semibold text-accent-ink">
                    {bulletSign(data)}
                  </span>
                  <span className={cx('min-w-0 flex-1', closed && 'text-muted line-through', data.type === 'note' && 'text-ink-2')}>
                    {data.priority && <span className="mr-1 font-semibold text-accent-ink">*</span>}
                    {data.time && <span className="mr-1 text-ink-2 tabular-nums">{data.time}</span>}
                    {data.text}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {!error && (
        <form onSubmit={(event) => void add(event)} className="mt-2 flex items-center gap-2">
          <input
            ref={input}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Anotar (o evento, - nota, 9h …)"
            aria-label="Anotar no dia de hoje"
            enterKeyHint="done"
            disabled={!rows}
            className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-plane px-3 text-sm outline-none focus:border-accent"
          />
          <button
            type="submit"
            aria-label="Anotar"
            title="Anotar"
            disabled={!rows || saving || !text.trim()}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-white transition active:scale-90 disabled:opacity-40"
          >
            <Plus size={20} />
          </button>
        </form>
      )}
      <button type="button" className="mt-2 text-xs font-medium text-accent-ink" onClick={onOpenApp}>
        Abrir o {APP_NAMES.task}
      </button>
    </Widget>
  )
}
