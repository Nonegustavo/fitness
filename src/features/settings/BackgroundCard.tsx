import { BatteryCharging, Settings2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button, Card, Switch } from '../../components/ui'
import { Background, backgroundSupported, refreshBackground, setBackgroundEnabled, useBackgroundStatus } from '../../sync/background'

/** Ajustes, in an Android app that has the background service (src/sync/background.ts). */
export function BackgroundCard() {
  const status = useBackgroundStatus()
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    void refreshBackground()
  }, [])
  if (!backgroundSupported() || !status) return null

  const toggle = async (on: boolean) => {
    setSaving(true)
    try {
      await setBackgroundEnabled(on)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title="Segundo plano">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-sm">Sincronizar com o app fechado</span>
          <span className="block text-xs text-muted">A cada 5 minutos manda e busca os registros, a cada hora busca o Garmin e a cada meia hora lê o Health Connect, assim o Claude lê tudo em dia.</span>
        </span>
        <Switch checked={status.enabled} disabled={saving} label="Sincronizar com o app fechado" onChange={(on) => void toggle(on)} />
      </div>
      {status.enabled && (
        <>
          <p className="mt-2 text-sm text-ink-2">
            {status.running
              ? 'Ligado: o app segue sincronizando quando sai da tela. Uma notificação discreta mostra isso, e você pode silenciá-la.'
              : 'Liga na próxima vez que o app abrir.'}
          </p>
          {!status.batteryUnrestricted && (
            <p className="mt-2 text-sm text-critical">O celular ainda pode pausar o app para economizar bateria.</p>
          )}
          {status.xiaomi && (
            <p className="mt-2 text-xs text-muted">
              No Xiaomi, nos ajustes do app, ligue o Início automático e deixe a Economia de bateria em Sem restrições. Nos apps
              recentes, segure o app e toque no cadeado: assim ele não fecha quando você limpa os recentes.
            </p>
          )}
          <p className="mt-2 text-xs text-muted">Fechar o app arrastando nos recentes para a sincronização até ele abrir de novo.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!status.batteryUnrestricted && (
              <Button size="sm" variant="primary" onClick={() => void Background.askBatteryExemption()}>
                <BatteryCharging size={16} /> Liberar a bateria
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void Background.openAppSettings()}>
              <Settings2 size={16} /> Abrir ajustes do app
            </Button>
          </div>
        </>
      )}
    </Card>
  )
}
