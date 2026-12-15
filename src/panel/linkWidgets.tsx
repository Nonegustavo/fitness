import { CalendarCheck, FilePlus, Library, StickyNote } from 'lucide-react'
import { useEffect, useState } from 'react'
import { IconTile } from '../components/tone'
import { Empty } from '../components/ui'
import { useSettings } from '../db/hooks'
import type { DayKey } from '../lib/dates'
import { appIcon, canLaunchApps } from './native'
import { cachedBooks, PanelError, readBooks, rememberBooks, type NoteBook } from './remote'
import { shortcutLink } from './shortcuts'
import { Widget } from './Widget'

// NoneNote's own colors for its books (its index.css), for the small spine beside each name.
const BOOK_COLORS: Record<string, string> = {
  amber: '#d97706',
  rose: '#e11d48',
  violet: '#7c3aed',
  blue: '#2563eb',
  teal: '#0d9488',
  green: '#16a34a',
  stone: '#78716c',
}

/** The NoneNote widget: a new note, today's note, all the notes, and a button for each book. */
export function NotesWidget({ today, opening, onOpen }: { today: DayKey; opening: number; onOpen: (url: string) => void }) {
  const [books, setBooks] = useState<NoteBook[] | undefined>(() => cachedBooks())
  const [error, setError] = useState<string>()

  // At each opening of the panel; the last list stays on screen meanwhile.
  useEffect(() => {
    let current = true
    readBooks()
      .then((fresh) => {
        if (!current) return
        setBooks(fresh)
        rememberBooks(fresh)
        setError(undefined)
      })
      .catch((failure: unknown) => {
        if (current) setError(failure instanceof PanelError ? failure.message : 'Não foi possível ler os livros agora.')
      })
    return () => {
      current = false
    }
  }, [opening])

  const actions = [
    { label: 'Nova nota', icon: FilePlus, route: 'nova' },
    { label: 'Nota do dia', icon: CalendarCheck, route: `dia/${today}` },
    { label: 'Notas', icon: StickyNote, route: '' },
    { label: 'Livros', icon: Library, route: 'livros' },
  ]

  return (
    <Widget id="notes" summary={books && books.length > 0 ? (books.length === 1 ? '1 livro' : `${books.length} livros`) : undefined}>
      <div className="grid grid-cols-4 gap-1">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={() => onOpen(shortcutLink('note', action.route))}
            className="flex flex-col items-center gap-1 rounded-xl px-0.5 py-2 text-center active:scale-[0.97] active:bg-surface-2"
          >
            <IconTile icon={action.icon} tone="journal" size="md" />
            <span className="line-clamp-2 text-[11px] leading-tight">{action.label}</span>
          </button>
        ))}
      </div>
      {books && books.length > 0 && (
        <ul aria-label="Livros" className="mt-2 grid grid-cols-2 gap-1.5">
          {books.map((book) => (
            <li key={book.id}>
              <button
                type="button"
                onClick={() => onOpen(shortcutLink('note', `?livro=${encodeURIComponent(book.id)}`))}
                className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-line px-2.5 text-left text-sm active:scale-[0.98] active:bg-surface-2"
              >
                <span aria-hidden className="h-5 w-1.5 shrink-0 rounded-full" style={{ background: BOOK_COLORS[book.color ?? ''] ?? BOOK_COLORS.stone }} />
                <span className="min-w-0 flex-1 truncate">{book.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && !books && <p className="mt-2 text-xs text-muted">{error}</p>}
    </Widget>
  )
}

/** The phone's apps chosen for the panel, opened as from their icons. */
export function AppsWidget({ onLaunch }: { onLaunch: (id: string) => void }) {
  const apps = useSettings().panelApps ?? []
  if (!canLaunchApps()) {
    return (
      <Widget id="apps">
        <Empty>Para abrir outros aplicativos daqui, o NoneFit precisa da versão nova instalada pelo cabo.</Empty>
      </Widget>
    )
  }
  return (
    <Widget id="apps">
      {apps.length === 0 && <Empty>Nenhum aplicativo escolhido. Toque em Editar painel.</Empty>}
      <div className="grid grid-cols-4 gap-1">
        {apps.map((app) => (
          <button
            key={app.id}
            type="button"
            onClick={() => onLaunch(app.id)}
            className="flex flex-col items-center gap-1 rounded-xl px-0.5 py-2 text-center active:scale-[0.97] active:bg-surface-2"
          >
            <AppIcon id={app.id} label={app.label} />
            <span className="line-clamp-2 text-[11px] leading-tight">{app.label}</span>
          </button>
        ))}
      </div>
    </Widget>
  )
}

/** An app's own icon, or its initial when the phone gives none. */
export function AppIcon({ id, label }: { id: string; label?: string }) {
  const icon = appIcon(id)
  if (icon) return <img src={icon} alt="" className="size-10 rounded-xl" />
  return (
    <span aria-hidden className="flex size-10 items-center justify-center rounded-xl bg-surface-2 text-sm font-semibold text-ink-2">
      {(label ?? id).slice(0, 1).toUpperCase()}
    </span>
  )
}
