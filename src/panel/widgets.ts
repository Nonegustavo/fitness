import {
  AppWindow,
  BookOpen,
  CalendarDays,
  CircleGauge,
  CloudSun,
  Dumbbell,
  GlassWater,
  LayoutGrid,
  Library,
  ListChecks,
  Moon,
  Scale,
  Sparkle,
  Utensils,
  type LucideIcon,
} from 'lucide-react'
import type { Tone } from '../components/tone'

export type WidgetId =
  | 'workout'
  | 'now'
  | 'tasks'
  | 'habits'
  | 'water'
  | 'food'
  | 'sleep'
  | 'weather'
  | 'agenda'
  | 'readiness'
  | 'weight'
  | 'shortcuts'
  | 'notes'
  | 'apps'

export interface PanelWidget {
  id: WidgetId
  label: string
  detail: string
  icon: LucideIcon
  tone: Tone
}

/** Everything the panel can show (the views are in PanelApp.tsx). */
export const WIDGETS: PanelWidget[] = [
  { id: 'workout', label: 'Treino', detail: 'Marcar as séries, mudar carga e repetições, ver o descanso e começar a ficha do dia', icon: Dumbbell, tone: 'training' },
  { id: 'now', label: 'Agora', detail: 'O próximo passo do dia (pesagem, refeição, água, hábitos), com um botão', icon: Sparkle, tone: 'today' },
  { id: 'tasks', label: 'Tarefas de hoje', detail: 'A página de hoje do NoneTask, para marcar e anotar', icon: BookOpen, tone: 'analysis' },
  { id: 'habits', label: 'Hábitos', detail: 'O check do dia; segure um hábito para dizer que hoje não vai fazer', icon: ListChecks, tone: 'habits' },
  { id: 'water', label: 'Água', detail: 'O total do dia contra a meta, com botões de 1 toque', icon: GlassWater, tone: 'water' },
  { id: 'food', label: 'Alimentação', detail: 'Calorias e macros do dia contra a meta', icon: Utensils, tone: 'food' },
  { id: 'sleep', label: 'Sono', detail: 'A última noite (nota, horários e fases) contra a meta, e a hora de dormir hoje', icon: Moon, tone: 'sleep' },
  { id: 'weather', label: 'Clima', detail: 'O tempo agora, a máxima e a mínima, a chuva das próximas horas e dos próximos dias', icon: CloudSun, tone: 'water' },
  { id: 'agenda', label: 'Próximos treinos', detail: 'Os treinos de hoje e os próximos do calendário, com o tempo na hora de cada um', icon: CalendarDays, tone: 'training' },
  { id: 'readiness', label: 'Prontidão', detail: 'A nota de 0 a 100 para treinar hoje e o que pesa nela', icon: CircleGauge, tone: 'recovery' },
  { id: 'weight', label: 'Peso', detail: 'A última pesagem, a tendência e a meta, com um botão para registrar', icon: Scale, tone: 'body' },
  { id: 'shortcuts', label: 'Atalhos', detail: 'Telas do NoneFit, do NoneCash, do NoneTask e do NoneNote, escolhidas por você', icon: LayoutGrid, tone: 'settings' },
  { id: 'notes', label: 'NoneNote', detail: 'Uma nota nova, a nota do dia e os seus livros, a um toque', icon: Library, tone: 'journal' },
  { id: 'apps', label: 'Aplicativos', detail: 'Atalhos para outros apps do celular (WhatsApp, e-mail, Discord…), escolhidos por você', icon: AppWindow, tone: 'settings' },
]

/** Until arranged: what's done from the panel first, then the shortcuts. */
export const DEFAULT_WIDGETS: WidgetId[] = ['workout', 'now', 'tasks', 'habits', 'shortcuts']

const byId = new Map<string, PanelWidget>(WIDGETS.map((widget) => [widget.id, widget]))

export const widgetInfo = (id: WidgetId): PanelWidget => byId.get(id)!

/** The chosen widgets in their order, each once; an id this version doesn't know is skipped. */
export const chosenWidgets = (ids: string[] | undefined): PanelWidget[] =>
  [...new Set(ids ?? DEFAULT_WIDGETS)].flatMap((id) => byId.get(id) ?? [])

/** The ids after adding one (at the end) or taking it out. */
export function toggleWidget(ids: string[] | undefined, id: WidgetId): WidgetId[] {
  const current = chosenWidgets(ids).map((widget) => widget.id)
  return current.includes(id) ? current.filter((other) => other !== id) : [...current, id]
}
