import { CircleMinus, CirclePlus, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import { SortableList } from '../components/Sortable'
import { IconTile } from '../components/tone'
import { Button, IconButton } from '../components/ui'
import { useSettings } from '../db/hooks'
import { updateSettings } from '../db/settings'
import { APP_NAMES, chosenShortcuts, MAX_SHORTCUTS, SHORTCUTS, toggleShortcut, type PanelApp } from './shortcuts'
import { chosenWidgets, toggleWidget, WIDGETS, type PanelWidget, type WidgetId } from './widgets'

// Used in the panel itself ("Editar painel") and in Ajustes. Every change saves at once and syncs.

/** What the panel shows, and in what order. */
export function WidgetsEditor() {
  const settings = useSettings()
  const chosen = chosenWidgets(settings.panelWidgets)
  const left = WIDGETS.filter((widget) => !chosen.includes(widget))
  // From the stored list, so two quick taps both count.
  const toggle = (id: WidgetId) => void updateSettings((stored) => ({ panelWidgets: toggleWidget(stored.panelWidgets, id) }))
  const text = (widget: PanelWidget) => (
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium">{widget.label}</span>
      <span className="block text-xs text-muted">{widget.detail}</span>
    </span>
  )
  return (
    <div>
      {chosen.length === 0 && <p className="py-3 text-sm text-muted">Nenhum: o painel abre vazio.</p>}
      <SortableList
        className="divide-y divide-line"
        itemClassName="flex items-center gap-2 bg-surface py-2"
        items={chosen}
        getId={(widget) => widget.id}
        onReorder={(list) => void updateSettings(() => ({ panelWidgets: list.map((widget) => widget.id) }))}
      >
        {(widget, handle) => (
          <>
            <span className="-ml-2 flex">{handle}</span>
            <IconTile icon={widget.icon} tone={widget.tone} />
            {text(widget)}
            <IconButton label={`Tirar ${widget.label}`} className="-mr-2" onClick={() => toggle(widget.id)}>
              <CircleMinus size={20} />
            </IconButton>
          </>
        )}
      </SortableList>
      {left.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-semibold">Para adicionar</h3>
          <ul className="divide-y divide-line">
            {left.map((widget) => (
              <li key={widget.id} className="flex items-center gap-2 py-2">
                <IconTile icon={widget.icon} tone={widget.tone} />
                {text(widget)}
                <IconButton label={`Adicionar ${widget.label}`} className="-mr-2 text-accent-ink" onClick={() => toggle(widget.id)}>
                  <CirclePlus size={20} />
                </IconButton>
              </li>
            ))}
          </ul>
        </>
      )}
      {settings.panelWidgets && <ToDefault onClick={() => void updateSettings(() => ({ panelWidgets: undefined }))} />}
    </div>
  )
}

const APPS: PanelApp[] = ['fit', 'cash', 'task']

/** The shortcuts of the "Atalhos" widget: the chosen ones in order, and the others to add, by app. */
export function ShortcutsEditor() {
  const settings = useSettings()
  const chosen = chosenShortcuts(settings.panelShortcuts)
  const full = chosen.length >= MAX_SHORTCUTS
  const toggle = (id: string) => void updateSettings((stored) => ({ panelShortcuts: toggleShortcut(stored.panelShortcuts, id) }))

  return (
    <div>
      {chosen.length === 0 && <p className="py-3 text-sm text-muted">Nenhum atalho escolhido.</p>}
      <SortableList
        className="divide-y divide-line"
        itemClassName="flex items-center gap-2 bg-surface py-0.5"
        items={chosen}
        getId={(shortcut) => shortcut.id}
        onReorder={(list) => void updateSettings(() => ({ panelShortcuts: list.map((shortcut) => shortcut.id) }))}
      >
        {(shortcut, handle) => (
          <>
            <span className="-ml-2 flex">{handle}</span>
            <IconTile icon={shortcut.icon} tone={shortcut.tone} />
            <span className="min-w-0 flex-1 truncate text-sm">
              {shortcut.label} <span className="text-xs text-muted">· {APP_NAMES[shortcut.app]}</span>
            </span>
            <IconButton label={`Tirar ${shortcut.label}`} className="-mr-2" onClick={() => toggle(shortcut.id)}>
              <CircleMinus size={20} />
            </IconButton>
          </>
        )}
      </SortableList>
      <p className="mt-3 text-xs text-muted">{full ? `O painel mostra até ${MAX_SHORTCUTS} atalhos.` : 'Toque para adicionar:'}</p>
      {!full &&
        APPS.map((app) => {
          const left = SHORTCUTS.filter((shortcut) => shortcut.app === app && !chosen.includes(shortcut))
          if (left.length === 0) return null
          return (
            <div key={app} className="mt-2">
              <p className="text-xs font-medium text-ink-2">{APP_NAMES[app]}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {left.map((shortcut) => (
                  <button
                    key={shortcut.id}
                    type="button"
                    aria-label={`Adicionar ${shortcut.label}`}
                    onClick={() => toggle(shortcut.id)}
                    className="rounded-full border border-line px-3 py-1.5 text-xs transition active:scale-[0.97]"
                  >
                    + {shortcut.label}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      {settings.panelShortcuts && <ToDefault onClick={() => void updateSettings(() => ({ panelShortcuts: undefined }))} />}
    </div>
  )
}

const ToDefault = ({ onClick }: { onClick: () => void }) => (
  <Button size="sm" variant="ghost" className="mt-3 -ml-3" onClick={onClick}>
    <RotateCcw size={14} /> Voltar ao padrão
  </Button>
)

/** The panel's own edit mode: the widgets, and the shortcuts while that widget is in. */
export default function PanelEditor({ footer }: { footer: ReactNode }) {
  const settings = useSettings()
  const withShortcuts = chosenWidgets(settings.panelWidgets).some((widget) => widget.id === 'shortcuts')
  return (
    <>
      <section className="rounded-2xl border border-line bg-surface p-4">
        <h2 className="mb-1 text-sm font-semibold text-ink-2">Widgets, nesta ordem</h2>
        <WidgetsEditor />
      </section>
      {withShortcuts && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <h2 className="mb-1 text-sm font-semibold text-ink-2">Atalhos</h2>
          <ShortcutsEditor />
        </section>
      )}
      {footer}
    </>
  )
}
