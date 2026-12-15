import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CloudSun,
  CreditCard,
  Dumbbell,
  FilePlus,
  GlassWater,
  Hourglass,
  House,
  Library,
  ListChecks,
  Moon,
  NotebookPen,
  PenLine,
  PiggyBank,
  Receipt,
  ReceiptText,
  Ruler,
  Scale,
  Sparkles,
  SportShoe,
  StickyNote,
  Telescope,
  Utensils,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { Tone } from '../components/tone'

/** The four apps, each opened by its own link (fitness://app/…, nonecash://app/…, nonetask://app/…, nonenote://app/…). */
export type PanelApp = 'fit' | 'cash' | 'task' | 'note'

export const APP_NAMES: Record<PanelApp, string> = { fit: 'NoneFit', cash: 'NoneCash', task: 'NoneTask', note: 'NoneNote' }

/** Each app in its own color: NoneCash's green and NoneTask's violet are the closest tones of this app. */
export const APP_TONES: Record<PanelApp, Tone> = { fit: 'today', cash: 'food', task: 'analysis', note: 'journal' }

export const SCHEMES: Record<PanelApp, string> = { fit: 'fitness', cash: 'nonecash', task: 'nonetask', note: 'nonenote' }

export interface PanelShortcut {
  id: string
  app: PanelApp
  label: string
  /** The app's route, with its query ("gastos?novo=1"); empty for its first screen. */
  route: string
  icon: LucideIcon
  tone: Tone
}

/** Every shortcut the panel offers. The routes are the ones each app's links already open. */
export const SHORTCUTS: PanelShortcut[] = [
  { id: 'fit.food', app: 'fit', label: 'Refeição', route: 'alimentacao/adicionar', icon: Utensils, tone: 'food' },
  { id: 'fit.water', app: 'fit', label: 'Água', route: 'agua', icon: GlassWater, tone: 'water' },
  { id: 'fit.training', app: 'fit', label: 'Treinos', route: 'treinos', icon: Dumbbell, tone: 'training' },
  { id: 'fit.weight', app: 'fit', label: 'Peso', route: 'corpo?novo=peso', icon: Scale, tone: 'body' },
  { id: 'fit.measure', app: 'fit', label: 'Medição', route: 'corpo?novo=medida', icon: Ruler, tone: 'body' },
  { id: 'fit.habits', app: 'fit', label: 'Hábitos', route: 'habitos', icon: ListChecks, tone: 'habits' },
  { id: 'fit.journal', app: 'fit', label: 'Diário', route: 'diario', icon: NotebookPen, tone: 'journal' },
  { id: 'fit.calendar', app: 'fit', label: 'Calendário', route: 'calendario', icon: CalendarDays, tone: 'training' },
  { id: 'fit.running', app: 'fit', label: 'Corrida', route: 'corrida', icon: SportShoe, tone: 'today' },
  { id: 'fit.sleep', app: 'fit', label: 'Sono', route: 'sono', icon: Moon, tone: 'sleep' },
  { id: 'fit.analysis', app: 'fit', label: 'Análise', route: 'analise', icon: Sparkles, tone: 'analysis' },
  { id: 'fit.weather', app: 'fit', label: 'Clima', route: 'clima', icon: CloudSun, tone: 'water' },
  { id: 'fit.home', app: 'fit', label: 'Hoje', route: '', icon: House, tone: 'today' },
  { id: 'cash.expense', app: 'cash', label: 'Novo gasto', route: 'gastos?novo=1', icon: ReceiptText, tone: 'food' },
  { id: 'cash.expenses', app: 'cash', label: 'Gastos', route: 'gastos', icon: Receipt, tone: 'food' },
  { id: 'cash.bills', app: 'cash', label: 'Contas', route: 'contas', icon: CalendarClock, tone: 'food' },
  { id: 'cash.cards', app: 'cash', label: 'Cartões', route: 'cartoes', icon: CreditCard, tone: 'food' },
  { id: 'cash.invest', app: 'cash', label: 'Investimentos', route: 'investimentos', icon: PiggyBank, tone: 'food' },
  { id: 'cash.pending', app: 'cash', label: 'Pendentes', route: 'pendentes', icon: Hourglass, tone: 'food' },
  { id: 'cash.home', app: 'cash', label: 'Resumo', route: '', icon: Wallet, tone: 'food' },
  { id: 'task.note', app: 'task', label: 'Anotar', route: '?anotar=1', icon: PenLine, tone: 'analysis' },
  { id: 'task.today', app: 'task', label: 'Página de hoje', route: '', icon: BookOpen, tone: 'analysis' },
  { id: 'task.month', app: 'task', label: 'Mês', route: 'mes', icon: CalendarRange, tone: 'analysis' },
  { id: 'task.future', app: 'task', label: 'Futuro', route: 'futuro', icon: Telescope, tone: 'analysis' },
  { id: 'note.new', app: 'note', label: 'Nova nota', route: 'nova', icon: FilePlus, tone: 'journal' },
  { id: 'note.home', app: 'note', label: 'Notas', route: '', icon: StickyNote, tone: 'journal' },
  { id: 'note.books', app: 'note', label: 'Livros', route: 'livros', icon: Library, tone: 'journal' },
]

/** Until chosen in Ajustes: the everyday ones of each app, two rows of four. */
export const DEFAULT_SHORTCUTS = [
  'fit.food',
  'fit.water',
  'fit.training',
  'fit.weight',
  'cash.expense',
  'cash.bills',
  'task.month',
  'task.future',
]

/** The most the panel shows: three rows of four. */
export const MAX_SHORTCUTS = 12

const byId = new Map(SHORTCUTS.map((shortcut) => [shortcut.id, shortcut]))

/** The chosen shortcuts in their order; ids no longer offered are skipped. */
export function chosenShortcuts(ids: string[] | undefined): PanelShortcut[] {
  const seen = new Set<string>()
  const chosen: PanelShortcut[] = []
  for (const id of ids ?? DEFAULT_SHORTCUTS) {
    const shortcut = byId.get(id)
    if (!shortcut || seen.has(id)) continue
    seen.add(id)
    chosen.push(shortcut)
    if (chosen.length === MAX_SHORTCUTS) break
  }
  return chosen
}

/** The app's link: fitness://app/agua, nonecash://app/gastos?novo=1, nonetask://app/?anotar=1, nonenote://app/nova. */
export function shortcutLink(app: PanelApp, route: string): string {
  return `${SCHEMES[app]}://app/${route}`
}

/** The ids after adding or taking one out (added at the end; never past the limit). */
export function toggleShortcut(ids: string[] | undefined, id: string): string[] {
  const current = chosenShortcuts(ids).map((shortcut) => shortcut.id)
  if (current.includes(id)) return current.filter((other) => other !== id)
  return current.length >= MAX_SHORTCUTS ? current : [...current, id]
}
