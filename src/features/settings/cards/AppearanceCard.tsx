import { Card, Segmented } from '../../../components/ui'
import { useSettings } from '../../../db/hooks'
import { updateSettings } from '../../../db/settings'
import { asTheme, type Theme } from '../../../lib/theme'

/** The names of the looks, in the order the control shows them. */
export const THEME_NAMES: Record<Theme, string> = { light: 'Claro', dark: 'Escuro', system: 'Sistema' }

/** Light, dark or the device's mode, for the whole app (the side panel keeps its own background). */
export function AppearanceCard() {
  const theme = asTheme(useSettings().theme)
  return (
    <Card title="Tema">
      <Segmented<Theme>
        label="Tema"
        value={theme}
        options={(['light', 'dark', 'system'] as const).map((value) => ({ value, label: THEME_NAMES[value] }))}
        onChange={(chosen) => void updateSettings(() => ({ theme: chosen }))}
      />
      <p className="mt-2 text-xs text-muted">Sistema segue o modo claro ou escuro do aparelho.</p>
    </Card>
  )
}
