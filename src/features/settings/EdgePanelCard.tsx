import { Layers, PanelRight, Settings2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Button, Card, cx, Segmented, Switch } from '../../components/ui'
import { useSettings } from '../../db/hooks'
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
import { ShortcutsEditor, WidgetsEditor } from '../../panel/PanelEditor'
import { chosenWidgets } from '../../panel/widgets'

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
    <Card title="Alça">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-sm">Alça na borda da tela</span>
          <span className="block text-xs text-muted">Sobre qualquer app, abre o painel com os widgets que você escolher.</span>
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
          <p className="mt-2 text-xs text-muted">
            {status.pullOnly
              ? 'Puxe a alça para dentro para abrir o painel; só tocar nela não abre. Segure e arraste para subir ou descer.'
              : 'Toque na alça ou puxe para dentro para abrir. Segure e arraste para subir ou descer. Ela some enquanto o NoneFit está na tela.'}{' '}
            Ela precisa da{' '}
            <Link to="/ajustes?secao=segundo-plano" className="font-medium text-accent-ink">
              sincronização com o app fechado
            </Link>
            .
          </p>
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
          {status.handle && (
            // The handle itself is on the edge of this screen, changing with the sliders, where it stays over the app.
            <HandleSizeEditor size={status.handle} side={status.side} drawn={!status.pullOnly || !status.permission} />
          )}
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
          {status.xiaomi && (
            <p className="mt-3 text-xs text-muted">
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
        </>
      )}
    </Card>
  )
}

/** The panel's widgets, as "Editar painel" in the panel itself. */
export function PanelWidgetsCard() {
  if (!useEdgePanelStatus()?.enabled) return null
  return (
    <Card title="Widgets">
      <p className="mb-1 text-xs text-muted">
        O que o painel mostra, nesta ordem. Nele, toque no título de um widget para recolher ou abrir.
      </p>
      <WidgetsEditor />
    </Card>
  )
}

/** The shortcuts, while their widget is in the panel. */
export function PanelShortcutsCard() {
  const settings = useSettings()
  const enabled = useEdgePanelStatus()?.enabled
  if (!enabled || !chosenWidgets(settings.panelWidgets).some((widget) => widget.id === 'shortcuts')) return null
  return (
    <Card title="Atalhos">
      <ShortcutsEditor />
    </Card>
  )
}

/** The apps widget's list is read from the phone inside the panel, so it's chosen there. */
export function PanelAppsCard() {
  const settings = useSettings()
  const enabled = useEdgePanelStatus()?.enabled
  if (!enabled || !chosenWidgets(settings.panelWidgets).some((widget) => widget.id === 'apps')) return null
  return (
    <Card title="Aplicativos">
      <p className="text-sm text-muted">
        {settings.panelApps?.length
          ? `${settings.panelApps.map((app) => app.label).join(', ')}. `
          : 'Nenhum aplicativo escolhido ainda. '}
        Para escolher, abra o painel e toque em Editar painel.
      </p>
    </Card>
  )
}

const SIZE_FIELDS: { key: keyof HandleSize; label: string }[] = [
  { key: 'height', label: 'Altura' },
  { key: 'width', label: 'Grossura' },
  { key: 'gap', label: 'Distância da borda' },
]

/** The handle's size, with a drawing of it at its real size (1 dp is about a CSS pixel) when it isn't in sight. */
function HandleSizeEditor({ size, side, drawn }: { size: HandleSize; side: PanelSide; drawn: boolean }) {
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
      {drawn && (
        <div
          aria-hidden
          className={cx('relative w-16 shrink-0 overflow-hidden rounded-xl bg-surface-2', side === 'left' ? 'border-l-2' : 'border-r-2', 'border-line')}
        >
          <span
            className="absolute top-1/2 -translate-y-1/2 rounded-full bg-[rgba(120,120,128,0.67)]"
            style={{ width: draft.width, height: draft.height, [side === 'left' ? 'left' : 'right']: draft.gap }}
          />
        </div>
      )}
    </div>
  )
}
