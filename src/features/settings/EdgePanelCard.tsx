import { ArrowDown, ArrowUp, Layers, PanelRight, Settings2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { IconTile } from '../../components/tone'
import { Button, Card, cx, IconButton, Segmented, Switch } from '../../components/ui'
import { useSettings } from '../../db/hooks'
import { updateSettings } from '../../db/settings'
import {
  EdgePanel,
  edgePanelSupported,
  refreshEdgePanel,
  setEdgePanelEnabled,
  HANDLE_LIMITS,
  setEdgePanelHandle,
  setEdgePanelSide,
  setEdgePanelTheme,
  useEdgePanelStatus,
  type HandleSize,
  type PanelSide,
  type PanelTheme,
} from '../../panel/native'
import {
  APP_NAMES,
  chosenShortcuts,
  MAX_SHORTCUTS,
  moveShortcut,
  SHORTCUTS,
  toggleShortcut,
  type PanelApp,
} from '../../panel/shortcuts'

/** Ajustes, in an Android app that has the side handle (src/panel). */
export function EdgePanelCard() {
  const status = useEdgePanelStatus()
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    void refreshEdgePanel()
    // Back from Android's permission screen: the answer is read again.
    const again = () => {
      if (document.visibilityState === 'visible') void refreshEdgePanel()
    }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])
  if (!edgePanelSupported() || !status) return null

  const toggle = async (on: boolean) => {
    setSaving(true)
    try {
      await setEdgePanelEnabled(on)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title="Alça lateral" icon={PanelRight} tone="today">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-sm">Alça na borda da tela</span>
          <span className="block text-xs text-muted">
            Sobre qualquer app, abre um painel com as tarefas de hoje do NoneTask, o "Agora" e atalhos dos três apps.
          </span>
        </span>
        <Switch checked={status.enabled} disabled={saving} label="Alça na borda da tela" onChange={(on) => void toggle(on)} />
      </div>
      {status.enabled && (
        <>
          {!status.permission && (
            <div className="mt-3 rounded-xl bg-surface-2 p-3">
              <p className="text-sm">Falta o Android deixar o NoneFit aparecer sobre os outros apps.</p>
              <Button size="sm" variant="primary" className="mt-2" onClick={() => void EdgePanel.askPermission()}>
                <Layers size={16} /> Permitir sobre outros apps
              </Button>
            </div>
          )}
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-sm">Lado</span>
            <Segmented<PanelSide>
              label="Lado da alça"
              value={status.side}
              options={[
                { value: 'left', label: 'Esquerda' },
                { value: 'right', label: 'Direita' },
              ]}
              onChange={(side) => void setEdgePanelSide(side)}
            />
          </div>
          {status.handle && <HandleSizeEditor size={status.handle} side={status.side} />}
          {status.theme && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-sm">Fundo do painel</span>
              <Segmented<PanelTheme>
                label="Fundo do painel"
                value={status.theme}
                options={[
                  { value: 'dark', label: 'Escuro' },
                  { value: 'light', label: 'Claro' },
                  { value: 'system', label: 'Celular' },
                ]}
                onChange={(theme) => void setEdgePanelTheme(theme)}
              />
            </div>
          )}
          <p className="mt-2 text-xs text-muted">
            Toque na alça ou puxe para dentro para abrir. Segure e arraste para subir ou descer. Ela some enquanto o NoneFit está na
            tela e precisa do segundo plano ligado.
          </p>
          {status.xiaomi && (
            <p className="mt-2 text-xs text-muted">
              No Xiaomi, se um atalho não abrir o app, ligue nas Outras permissões do NoneFit a de abrir janelas em segundo plano.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {status.permission && (
              <Button size="sm" onClick={() => void EdgePanel.open()}>
                <PanelRight size={16} /> Ver o painel
              </Button>
            )}
            {status.xiaomi && (
              <Button size="sm" variant="ghost" onClick={() => void EdgePanel.openAppSettings()}>
                <Settings2 size={16} /> Abrir ajustes do app
              </Button>
            )}
          </div>
          <ShortcutsEditor />
        </>
      )}
    </Card>
  )
}

const SIZE_FIELDS: { key: keyof HandleSize; label: string }[] = [
  { key: 'height', label: 'Altura' },
  { key: 'width', label: 'Grossura' },
  { key: 'gap', label: 'Distância da borda' },
]

/**
 * The handle's size, with a drawing of it at its real size (1 dp is about a CSS pixel): the handle itself
 * hides while the app is on the screen.
 */
function HandleSizeEditor({ size, side }: { size: HandleSize; side: PanelSide }) {
  const [draft, setDraft] = useState(size)
  useEffect(() => setDraft(size), [size])
  const save = (next: HandleSize) => void setEdgePanelHandle(next)
  return (
    <div className="mt-3 flex items-stretch gap-3">
      <div className="min-w-0 flex-1 space-y-2">
        {SIZE_FIELDS.map(({ key, label }) => (
          <label key={key} className="block">
            <span className="flex justify-between text-sm">
              {label} <span className="text-muted tabular-nums">{draft[key]} dp</span>
            </span>
            <input
              type="range"
              min={HANDLE_LIMITS[key].min}
              max={HANDLE_LIMITS[key].max}
              value={draft[key]}
              onChange={(event) => setDraft({ ...draft, [key]: Number(event.target.value) })}
              onPointerUp={() => save(draft)}
              onKeyUp={() => save(draft)}
              onBlur={() => save(draft)}
              className="w-full accent-accent"
            />
          </label>
        ))}
      </div>
      <div
        aria-hidden
        className={cx('relative w-16 shrink-0 overflow-hidden rounded-xl bg-surface-2', side === 'left' ? 'border-l-2' : 'border-r-2', 'border-line')}
      >
        <span
          className="absolute top-1/2 -translate-y-1/2 rounded-full bg-[rgba(120,120,128,0.67)]"
          style={{ width: draft.width, height: draft.height, [side === 'left' ? 'left' : 'right']: draft.gap }}
        />
      </div>
    </div>
  )
}

const APPS: PanelApp[] = ['fit', 'cash', 'task']

/** The panel's shortcuts: the chosen ones in order, and the others to add, by app. */
function ShortcutsEditor() {
  const settings = useSettings()
  const chosen = chosenShortcuts(settings.panelShortcuts)
  const chosenIds = new Set(chosen.map((shortcut) => shortcut.id))
  const full = chosen.length >= MAX_SHORTCUTS
  const change = (next: (stored: string[] | undefined) => string[]) =>
    void updateSettings((stored) => ({ panelShortcuts: next(stored.panelShortcuts) }))

  return (
    <div className="mt-4 border-t border-line pt-3">
      <h3 className="text-sm font-semibold text-ink-2">Atalhos do painel</h3>
      {chosen.length === 0 && <p className="mt-2 text-sm text-muted">Nenhum: o painel mostra só as tarefas e o "Agora".</p>}
      <ul className="mt-2 space-y-1">
        {chosen.map((shortcut, index) => (
          <li key={shortcut.id} className="flex items-center gap-2">
            <IconTile icon={shortcut.icon} tone={shortcut.tone} />
            <span className="min-w-0 flex-1 truncate text-sm">
              {shortcut.label} <span className="text-xs text-muted">· {APP_NAMES[shortcut.app]}</span>
            </span>
            <IconButton label={`Subir ${shortcut.label}`} disabled={index === 0} onClick={() => change((ids) => moveShortcut(ids, shortcut.id, -1))}>
              <ArrowUp size={16} />
            </IconButton>
            <IconButton
              label={`Descer ${shortcut.label}`}
              disabled={index === chosen.length - 1}
              onClick={() => change((ids) => moveShortcut(ids, shortcut.id, 1))}
            >
              <ArrowDown size={16} />
            </IconButton>
            <IconButton label={`Tirar ${shortcut.label}`} onClick={() => change((ids) => toggleShortcut(ids, shortcut.id))}>
              <X size={16} />
            </IconButton>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">{full ? `O painel mostra até ${MAX_SHORTCUTS} atalhos.` : 'Toque para pôr no painel:'}</p>
      {!full &&
        APPS.map((app) => {
          const left = SHORTCUTS.filter((shortcut) => shortcut.app === app && !chosenIds.has(shortcut.id))
          if (left.length === 0) return null
          return (
            <div key={app} className="mt-2">
              <p className="text-xs font-medium text-ink-2">{APP_NAMES[app]}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {left.map((shortcut) => (
                  <button
                    key={shortcut.id}
                    type="button"
                    onClick={() => change((ids) => toggleShortcut(ids, shortcut.id))}
                    className="rounded-full border border-line px-3 py-1 text-xs transition active:scale-[0.97]"
                  >
                    + {shortcut.label}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      {settings.panelShortcuts && (
        <Button size="sm" variant="ghost" className="mt-3" onClick={() => void updateSettings(() => ({ panelShortcuts: undefined }))}>
          Voltar ao padrão
        </Button>
      )}
    </div>
  )
}
