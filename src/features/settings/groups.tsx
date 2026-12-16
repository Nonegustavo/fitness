import {
  Bell,
  Cloud,
  DatabaseBackup,
  PanelBottom,
  PanelRight,
  Smartphone,
  SunMoon,
  UserRound,
  Watch,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { bottomSections } from '../../components/sections'
import type { Tone } from '../../components/tone'
import { useSettings } from '../../db/hooks'
import type { SmartReminders } from '../../db/types'
import { asTheme } from '../../lib/theme'
import { AppUpdateCard } from '../../ota/AppUpdateCard'
import { RUNNING } from '../../ota/native'
import { edgePanelSupported, useEdgePanelStatus, type EdgePanelStatus } from '../../panel/native'
import { chosenWidgets } from '../../panel/widgets'
import { useSyncState } from '../../sync/controller'
import { BodyProfileCard } from '../body/BodyProfile'
import { GarminCard } from '../garmin/GarminCard'
import { HealthConnectCard } from '../healthconnect/HealthConnectCard'
import { isAndroidApp } from '../healthconnect/plugin'
import { SisrunCard } from '../sisrun/SisrunCard'
import { needsAttention, worstSource, type SourceHealth, type SourceId } from '../status/health'
import { StatusCard } from '../status/StatusCard'
import { useSourceHealth } from '../status/useSourceHealth'
import { BackgroundCard } from './BackgroundCard'
import { AppearanceCard, THEME_NAMES } from './cards/AppearanceCard'
import { BackupCard } from './cards/BackupCard'
import { NavBarCard } from './cards/NavBarCard'
import { ProfileCard } from './cards/ProfileCard'
import { SmartRemindersCard, WorkoutRemindersCard } from './cards/RemindersCards'
import { SitesCard } from './cards/SitesCard'
import { StorageCard } from './cards/StorageCard'
import { SyncCard } from './cards/SyncCard'
import { EdgePanelCard, PanelAppsCard, PanelShortcutsCard, PanelWidgetsCard } from './EdgePanelCard'

/** A part of Ajustes: a line on its list, and a screen with its cards. */
export interface SettingsGroup {
  id: string
  title: string
  icon: LucideIcon
  tone: Tone
  /** How it stands, or what's there, in a line. */
  summary: string
  /** Something in it asks for a look. */
  alert?: 'warn' | 'error'
  /** Each with the name links open it by (?secao=garmin). */
  cards: { id: string; card: ReactNode }[]
}

const LIST = new Intl.ListFormat('pt-BR', { type: 'conjunction' })
const alertOf = (source: SourceHealth | undefined) => (source?.level === 'warn' || source?.level === 'error' ? source.level : undefined)
/** Lowercases the first letter, for the text after "Garmin: ". */
const continued = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/** "3 ligados", "Nenhum ligado". */
export function remindersText(reminders: SmartReminders | undefined): string {
  const on = Object.values(reminders ?? {}).filter(Boolean).length
  return on === 0 ? 'Nenhum ligado' : on === 1 ? '1 ligado' : `${on} ligados`
}

/** The sources in use, or the one that needs a look ("Garmin: a última busca falhou"). */
export function sourcesText(sources: SourceHealth[]): string {
  const worst = worstSource(sources)
  if (worst && needsAttention(worst.level)) return `${worst.name}: ${continued(worst.text)}`
  // The photos only go up; they bring nothing.
  const on = sources.filter((source) => source.level === 'ok' && source.id !== 'photos').map((source) => source.name)
  return on.length === 0 ? 'Nenhuma ligada ainda' : LIST.format(on)
}

/** "Ligado · 5 widgets". */
export function panelText(status: EdgePanelStatus | undefined, widgets: number): string {
  if (!status?.enabled) return 'Desligado'
  if (!status.permission) return 'Falta a permissão do Android'
  return `Ligado · ${widgets === 1 ? '1 widget' : `${widgets} widgets`}`
}

/** Ajustes' groups, in blocks as the list shows them. What this device doesn't have is left out. */
export function useSettingsGroups(): SettingsGroup[][] {
  const settings = useSettings()
  const sync = useSyncState()
  const sources = useSourceHealth()
  const panel = useEdgePanelStatus()
  const android = isAndroidApp()
  const source = (id: SourceId) => sources.find((other) => other.id === id)
  const brought = sources.filter((other) => other.id !== 'sync' && other.id !== 'update')

  const blocks: (SettingsGroup | false)[][] = [
    [
      {
        id: 'conta',
        title: 'Conta e sincronização',
        icon: Cloud,
        tone: 'water',
        summary: source('sync')?.text ?? '',
        alert: alertOf(source('sync')),
        cards: [
          { id: 'sincronizacao', card: <SyncCard /> },
          { id: 'segundo-plano', card: <BackgroundCard /> },
        ],
      },
      (sync.configured || android) && {
        id: 'fontes',
        title: 'Fontes de dados',
        icon: Watch,
        tone: 'today',
        summary: sourcesText(brought),
        alert: alertOf(worstSource(brought)),
        cards: [
          { id: 'estado', card: <StatusCard /> },
          { id: 'garmin', card: <GarminCard /> },
          { id: 'sisrun', card: <SisrunCard /> },
          { id: 'health-connect', card: <HealthConnectCard /> },
        ],
      },
      {
        id: 'perfil',
        title: 'Perfil e medidas',
        icon: UserRound,
        tone: 'body',
        summary: 'Sobre mim, altura, sexo e locais de medida',
        cards: [
          { id: 'sobre-mim', card: <ProfileCard /> },
          { id: 'altura', card: <BodyProfileCard /> },
          { id: 'medidas', card: <SitesCard /> },
        ],
      },
    ],
    [
      android && {
        id: 'lembretes',
        title: 'Lembretes',
        icon: Bell,
        tone: 'habits',
        summary: remindersText(settings.smartReminders),
        cards: [
          { id: 'lembretes-do-dia', card: <SmartRemindersCard /> },
          { id: 'lembretes-de-treino', card: <WorkoutRemindersCard /> },
        ],
      },
      edgePanelSupported() && {
        id: 'painel',
        title: 'Painel lateral',
        icon: PanelRight,
        tone: 'analysis',
        summary: panelText(panel, chosenWidgets(settings.panelWidgets).length),
        alert: panel?.enabled && !panel.permission ? 'warn' : undefined,
        cards: [
          { id: 'alca', card: <EdgePanelCard /> },
          { id: 'widgets', card: <PanelWidgetsCard /> },
          { id: 'atalhos', card: <PanelShortcutsCard /> },
          { id: 'aplicativos', card: <PanelAppsCard /> },
        ],
      },
      {
        id: 'aparencia',
        title: 'Aparência',
        icon: SunMoon,
        tone: 'sleep',
        summary: THEME_NAMES[asTheme(settings.theme)],
        cards: [{ id: 'tema', card: <AppearanceCard /> }],
      },
      {
        id: 'barra',
        title: 'Barra de baixo',
        icon: PanelBottom,
        tone: 'training',
        summary: LIST.format(bottomSections(settings.navBar).map((section) => section.short ?? section.label)),
        cards: [{ id: 'secoes', card: <NavBarCard /> }],
      },
    ],
    [
      {
        id: 'dados',
        title: 'Backup e armazenamento',
        icon: DatabaseBackup,
        tone: 'food',
        summary: 'Exportar ou importar tudo',
        cards: [
          { id: 'backup', card: <BackupCard /> },
          { id: 'armazenamento', card: <StorageCard /> },
        ],
      },
      android && {
        id: 'app',
        title: 'Versão do app',
        icon: Smartphone,
        tone: 'settings',
        summary: source('update')?.level === 'warn' ? 'Há uma versão nova, pelo cabo' : `Versão ${RUNNING.build}`,
        alert: alertOf(source('update')),
        cards: [{ id: 'atualizacao', card: <AppUpdateCard /> }],
      },
    ],
  ]
  return blocks.map((block) => block.filter((group) => group !== false))
}
