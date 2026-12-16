import { Empty } from '../components/ui'
import { useSettings } from '../db/hooks'
import { appIcon, canLaunchApps } from './native'
import { Widget } from './Widget'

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
