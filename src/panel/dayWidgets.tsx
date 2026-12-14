import { Empty, SkeletonLines } from '../components/ui'
import { IconTile } from '../components/tone'
import { useSettings } from '../db/hooks'
import type { DayKey } from '../lib/dates'
import { formatMl, formatNumber } from '../lib/format'
import { DayProgress } from '../features/food/DayProgress'
import { goalsFor, sumNutrients, useFoodLogs, useTrainingDays } from '../features/food/nutrition'
import { dayGoals } from '../features/habits/day'
import { HabitCheckList } from '../features/habits/HabitCheckList'
import { useHabitLogs, useHabits } from '../features/habits/habits'
import { NowStepRow, useNowStep } from '../features/today/NowCard'
import { sumMl, useWaterLogs } from '../features/water/water'
import { WaterQuickAdd, WaterSummary } from '../features/water/WaterQuickAdd'
import { chosenShortcuts, shortcutLink } from './shortcuts'
import { Widget } from './Widget'
import type { WidgetId } from './widgets'

// The panel's widgets over what the app already has: the same data, drawn by the same parts.

/** "Agora" of the Hoje screen. What another widget here is for, it does there: `reveal` shows it, if it's in. */
export function NowWidget({ today, has, reveal }: { today: DayKey; has: (id: WidgetId) => boolean; reveal: (id: WidgetId) => void }) {
  const step = useNowStep(today, has('workout'))
  return (
    <Widget id="now" folded={step ? step.title : step === null && 'nada pendente'}>
      {step === undefined && <SkeletonLines lines={2} />}
      {step === null && <p className="text-sm text-muted">Nada pendente agora.</p>}
      {step && (
        <NowStepRow
          step={step}
          titled
          onStarted={has('workout') ? () => reveal('workout') : undefined}
          onLink={(to) => {
            if (to !== '/habitos' || !has('habits')) return false
            reveal('habits')
            return true
          }}
        />
      )}
    </Widget>
  )
}

export function HabitsWidget({ today }: { today: DayKey }) {
  const habits = useHabits()
  const logs = useHabitLogs(today, today)
  const goals =
    habits &&
    logs &&
    dayGoals(
      habits.filter((habit) => habit.archived === 0),
      new Map(logs.map((log) => [log.habitId, log])),
    )
  return (
    <Widget id="habits" summary={goals && goals.required.length > 0 && `${goals.done.length} de ${goals.required.length}`}>
      <HabitCheckList date={today} compact />
    </Widget>
  )
}

export function WaterWidget({ today }: { today: DayKey }) {
  const settings = useSettings()
  const logs = useWaterLogs(today, today)
  const total = logs && sumMl(logs)
  return (
    <Widget id="water" folded={total !== undefined && `${formatMl(total)} de ${formatMl(settings.waterGoalMl)}`}>
      {total === undefined ? <SkeletonLines lines={2} /> : <WaterSummary totalMl={total} goalMl={settings.waterGoalMl} />}
      <div className="mt-3">
        <WaterQuickAdd simple />
      </div>
    </Widget>
  )
}

export function FoodWidget({ today }: { today: DayKey }) {
  const settings = useSettings()
  const logs = useFoodLogs(today, today)
  // The training day too: its goals are other, and the bars would move once it came.
  const trainingDays = useTrainingDays(today, today)
  const day = logs && trainingDays && { totals: sumNutrients(logs.map((log) => log.nutrients)), goals: goalsFor(settings, trainingDays.has(today)) }
  return (
    <Widget
      id="food"
      folded={day && `${formatNumber(day.totals.kcal, 0)}${day.goals ? ` de ${formatNumber(day.goals.kcal, 0)}` : ''} kcal`}
    >
      {day ? <DayProgress totals={day.totals} goals={day.goals} date={today} today={today} /> : <SkeletonLines lines={4} />}
    </Widget>
  )
}

/** Shortcuts into the three apps. */
export function ShortcutsWidget({ onOpen }: { onOpen: (url: string) => void }) {
  const shortcuts = chosenShortcuts(useSettings().panelShortcuts)
  return (
    <Widget id="shortcuts">
      {shortcuts.length === 0 && <Empty>Nenhum atalho escolhido. Toque em Editar painel.</Empty>}
      <div className="grid grid-cols-4 gap-1">
        {shortcuts.map((shortcut) => (
          <button
            key={shortcut.id}
            type="button"
            onClick={() => onOpen(shortcutLink(shortcut.app, shortcut.route))}
            className="flex flex-col items-center gap-1 rounded-xl px-0.5 py-2 text-center active:scale-[0.97] active:bg-surface-2"
          >
            <IconTile icon={shortcut.icon} tone={shortcut.tone} size="md" />
            <span className="line-clamp-2 text-[11px] leading-tight">{shortcut.label}</span>
          </button>
        ))}
      </div>
    </Widget>
  )
}
