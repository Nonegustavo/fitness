import { Check, ChevronRight, List, Minus, Play, Plus, Undo2 } from 'lucide-react'
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { useNavigate } from 'react-router'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Button, cx, IconButton, SkeletonLines } from '../components/ui'
import type { PerformedSet, WorkoutSession, WorkoutTemplate } from '../db/types'
import type { DayKey } from '../lib/dates'
import { formatClock, formatDuration, formatNumber, parseClock, parseDecimal } from '../lib/format'
import { tapFeedback } from '../lib/haptics'
import { useTodayTemplate } from '../features/calendar/plans'
import { Elapsed, useStartWorkout } from '../features/training/components'
import { FinishWorkout } from '../features/training/FinishWorkout'
import { addRest, setRest, stopRest, useRestCountdown } from '../features/training/restTimer'
import { RirPicker } from '../features/training/RirPicker'
import { completeSetTimer, startSetTimer, stopSetTimer, useSetTimer } from '../features/training/setTimer'
import { SetTimerButton, SetTimerClock } from '../features/training/SetTimerControls'
import type { SetValues } from '../features/training/setValues'
import { summarize } from '../features/training/stats'
import { changeSet, completeSet, findActive, updateSession, useExerciseMap, useSessions, useTemplates } from '../features/training/training'
import { steppedValue } from '../features/training/workoutQueue'
import { FOOT_ACTION, Widget, WidgetFoot } from './Widget'
import { choiceOf, nextRestText, withSetValues, workoutView, type Choice, type CurrentSet, type ExerciseLine, type WorkoutView } from './workout'

/**
 * The workout from the panel: the set to do now with its values and reps in reserve, checking it off (with
 * the rest that follows), going to another set or exercise and reopening one done. Without one in progress,
 * starting the day's template.
 */
export function WorkoutWidget({ today }: { today: DayKey }) {
  const sessions = useSessions()
  const exercises = useExerciseMap()
  const active = findActive(sessions)
  // The set picked with its button or in the list.
  const [chosen, setChosen] = useState<Choice>()
  if (!sessions) {
    return (
      <Widget id="workout">
        <SkeletonLines lines={3} />
      </Widget>
    )
  }
  if (!active) return <NoWorkout today={today} sessions={sessions} />
  const view = workoutView(active, exercises, sessions, chosen)
  return (
    <Widget
      id="workout"
      summary={
        <>
          {active.name} · <Elapsed since={active.startedAt} />
        </>
      }
      folded={<FoldedWorkout view={view} />}
    >
      <ActiveWorkout session={active} view={view} onChoose={setChosen} />
    </Widget>
  )
}

/** The rest running, or the set to do. */
function FoldedWorkout({ view }: { view: WorkoutView }) {
  const rest = useRestCountdown()
  if (rest && rest.leftSec > 0) return <>Descanso {formatClock(rest.leftSec)}</>
  return view.set ? `${view.set.exercise} · ${view.set.label.toLowerCase()}` : 'todas as séries feitas'
}

function ActiveWorkout({
  session,
  view,
  onChoose,
}: {
  session: WorkoutSession
  view: WorkoutView
  onChoose: Dispatch<SetStateAction<Choice | undefined>>
}) {
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'exercises' | 'finish' | null>(null)
  const { set } = view

  return (
    <>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {set ? (
            <>
              <p className="line-clamp-2 leading-snug font-semibold">{set.exercise}</p>
              <p className="text-xs text-ink-2 tabular-nums">
                {[set.label, set.target && `meta ${set.target}`, set.previous && `última ${set.previous}`].filter(Boolean).join(' · ')}
              </p>
            </>
          ) : (
            <p className="text-sm">
              {view.total === 0 ? 'Este treino ainda não tem exercícios.' : `Tudo feito: ${view.total === 1 ? '1 série' : `${view.total} séries`}.`}
            </p>
          )}
        </div>
        {view.exercises.length > 1 && (
          <IconButton label="Escolher outro exercício" className="-mt-1 -mr-2" onClick={() => setDialog('exercises')}>
            <List size={20} />
          </IconButton>
        )}
      </div>

      {view.sets.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Séries do exercício">
          {view.sets.map((mark) => (
            <li key={mark.key}>
              <button
                type="button"
                aria-label={mark.done ? `Ver a série ${mark.label} (${mark.text})` : `Ir para a série ${mark.label}`}
                aria-current={mark.current || undefined}
                onClick={() => {
                  // Picked on purpose: the box's next tap is no double tap of the last one.
                  checkedAt = 0
                  onChoose(choiceOf(mark))
                }}
                className={cx(
                  'flex h-9 min-w-9 items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium tabular-nums transition active:scale-95',
                  mark.done ? 'bg-accent/10 text-ink-2' : 'bg-surface-2 text-muted',
                  mark.current && 'ring-2 ring-accent-ink',
                )}
              >
                {mark.done ? <Check size={14} aria-hidden className="text-accent-ink" /> : mark.label}
                {mark.text}
              </button>
            </li>
          ))}
        </ul>
      )}

      {set && <SetControls key={set.setKey} session={session} set={set} onChoose={onChoose} />}
      <RestLine next={set?.restSec} />

      <WidgetFoot>
        <button type="button" className={cx(FOOT_ACTION, 'text-ink-2')} onClick={() => navigate(`/treinos/sessao/${session.id}`)}>
          <span className="truncate">Abrir o treino</span>
          <ChevronRight size={16} aria-hidden className="shrink-0" />
        </button>
        {/* With every set done, finishing is what's left to do: it takes the color. */}
        <button
          type="button"
          className={cx(FOOT_ACTION, view.done < view.total ? 'text-ink-2' : 'bg-accent text-on-accent')}
          onClick={() => setDialog('finish')}
        >
          <Check size={16} aria-hidden className="shrink-0" />
          <span className="truncate">Finalizar</span>
        </button>
      </WidgetFoot>

      {dialog === 'exercises' && (
        <ExerciseSheet
          exercises={view.exercises}
          onClose={() => setDialog(null)}
          onPick={(setKey) => {
            onChoose({ key: setKey, stay: false })
            setDialog(null)
          }}
        />
      )}
      {dialog === 'finish' && <FinishWorkout session={session} onClose={() => setDialog(null)} />}
    </>
  )
}

/** A value changed here shows at once; after this long, what's stored rules again (it may change elsewhere). */
const DRAFT_MS = 800

/** When a set was last checked or reopened here. The next one takes its place under the finger: a double tap isn't for it. */
let checkedAt = 0
const DOUBLE_TAP_MS = 600

/** The set shown: checking it off (or reopening it), its values and its reps in reserve. */
function SetControls({
  session,
  set,
  onChoose,
}: {
  session: WorkoutSession
  set: CurrentSet
  onChoose: Dispatch<SetStateAction<Choice | undefined>>
}) {
  const toast = useToast()
  const running = useSetTimer()
  const timing = running?.setKey === set.setKey && !set.done ? running : undefined
  // Each tap counts from the one before, even before the database brings that one back.
  const [draft, setDraft] = useState<SetValues>()
  useEffect(() => {
    if (!draft) return
    const timer = setTimeout(() => setDraft(undefined), DRAFT_MS)
    return () => clearTimeout(timer)
  }, [draft])
  const shown: CurrentSet = { ...set, ...draft }
  const timed = set.type === 'time'
  const ready = set.done || timing !== undefined || (timed ? shown.durationSec : shown.reps) !== undefined
  const warmup = set.kind === 'warmup'

  const change = (field: keyof SetValues, value: number | undefined) => {
    if (value === undefined || value === shown[field]) return
    setDraft((current) => ({ ...current, [field]: value }))
    const target = { exerciseKey: set.exerciseKey, setKey: set.setKey, [field]: value }
    void updateSession(session.id, (current) => withSetValues(current, target) ?? current)
  }
  const stepper = (field: keyof SetValues, name: string, unit: string, show: (value: number) => string, parse: (text: string) => number | undefined) => (
    <Stepper
      name={name}
      unit={unit}
      value={shown[field]}
      show={show}
      parse={parse}
      onStep={(up) => {
        tapFeedback()
        change(field, steppedValue(shown, field, up))
      }}
      onType={(value) => change(field, value)}
    />
  )

  const put = (edit: (current: PerformedSet) => PerformedSet) =>
    void updateSession(session.id, (current) => changeSet(current, set.exerciseKey, set.setKey, edit))

  // Reopened, it stays in sight to be done again; its reps in reserve stay, as they show here.
  const reopen = () => {
    const before = session.exercises.find((e) => e.key === set.exerciseKey)?.sets.find((own) => own.key === set.setKey)
    if (!before) return
    put((current) => ({ ...current, done: false, completedAt: undefined }))
    toast({
      message: warmup ? 'Aquecimento desmarcado.' : `Série ${set.short} desmarcada.`,
      action: { label: 'Desfazer', onClick: () => put(() => before) },
    })
  }

  const toggle = () => {
    if (Date.now() - checkedAt < DOUBLE_TAP_MS) return
    checkedAt = Date.now()
    tapFeedback()
    if (set.done) {
      reopen()
      return
    }
    // Picked, it gives way to the next one once done.
    onChoose((current) => (current?.key === set.setKey ? { key: set.setKey, stay: false } : current))
    if (timing) {
      completeSetTimer()
      return
    }
    const { weightKg, reps, durationSec } = shown
    void completeSet(session.id, set.exerciseKey, set.setKey, { weightKg, reps, durationSec })
    if (set.restSec > 0) setRest({ endsAt: Date.now() + set.restSec * 1000, totalSec: set.restSec, label: set.exercise })
  }

  return (
    <>
      <div className="mt-3 flex gap-2">
        {set.type === 'weight_reps' && stepper('weightKg', 'a carga', 'kg', (value) => formatNumber(value, 2), parseDecimal)}
        {!timed && stepper('reps', 'as repetições', 'reps', String, parseCount)}
        {timed && (
          <>
            <div className="min-w-0 flex-1">
              {timing ? (
                <SetTimerClock timer={timing} label={set.short} />
              ) : (
                stepper('durationSec', 'o tempo', 'min:seg', formatClock, parseClock)
              )}
            </div>
            {!set.done && (
              <SetTimerButton
                running={!!timing}
                label={set.short}
                onStart={() =>
                  startSetTimer({
                    sessionId: session.id,
                    exerciseKey: set.exerciseKey,
                    setKey: set.setKey,
                    targetSec: shown.durationSec || undefined,
                    restSec: set.restSec,
                    label: set.exercise,
                  })
                }
                onStop={stopSetTimer}
              />
            )}
          </>
        )}
      </div>
      {/* What the widget is for, across it and under the thumb: the set to do in the color, a done one to take back. */}
      <button
        type="button"
        aria-pressed={set.done}
        disabled={!ready}
        onClick={toggle}
        className={cx(
          'mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50',
          set.done ? 'bg-surface-2 text-ink-2' : 'bg-accent text-on-accent',
        )}
      >
        {set.done ? <Undo2 size={18} aria-hidden /> : <Check size={18} aria-hidden />}
        {set.done ? (warmup ? 'Desmarcar aquecimento' : `Desmarcar série ${set.short}`) : warmup ? 'Concluir aquecimento' : 'Concluir série'}
      </button>
      {!warmup && !timed && (
        <div className="mt-2">
          <RirPicker rir={set.rir} label={set.short} onChange={(rir) => put((current) => ({ ...current, rir }))} />
        </div>
      )}
    </>
  )
}

const parseCount = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined)

/** −/+ around a value that can also be typed. */
function Stepper({
  name,
  unit,
  value,
  show,
  parse,
  onStep,
  onType,
}: {
  /** With its article: "a carga". */
  name: string
  unit: string
  value: number | undefined
  show: (value: number) => string
  parse: (text: string) => number | undefined
  onStep: (up: boolean) => void
  onType: (value: number) => void
}) {
  // What's being typed, taken in when the field is left.
  const [text, setText] = useState<string>()
  const shown = value === undefined ? '' : show(value)
  const commit = () => {
    const typed = text === undefined ? undefined : parse(text)
    setText(undefined)
    if (typed !== undefined) onType(typed)
  }
  // 36 px wide: with the two of them, half the panel's width still shows a load like 102,5 whole.
  const button = 'flex h-12 w-9 shrink-0 items-center justify-center rounded-xl text-ink-2 transition active:scale-90 active:bg-line'
  return (
    <div className="flex min-w-0 flex-1 items-center rounded-xl bg-surface-2">
      <button type="button" aria-label={`Diminuir ${name}`} className={button} onClick={() => onStep(false)}>
        <Minus size={18} />
      </button>
      <label className="min-w-0 flex-1 text-center">
        <input
          type="text"
          inputMode={unit === 'kg' ? 'decimal' : 'numeric'}
          autoComplete="off"
          aria-label={`Mudar ${name}`}
          placeholder="—"
          value={text ?? shown}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setText(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
          className="block w-full bg-transparent text-center text-lg leading-tight font-semibold tabular-nums outline-none placeholder:text-muted"
        />
        <span className="block text-[11px] leading-none text-muted">{unit}</span>
      </label>
      <button type="button" aria-label={`Aumentar ${name}`} className={button} onClick={() => onStep(true)}>
        <Plus size={18} />
      </button>
    </div>
  )
}

/**
 * The rest running, or how long the next one will be (`next`, the seconds after the set shown). Its end is
 * told by the notification, or by the app when it's on screen.
 */
function RestLine({ next }: { next: number | undefined }) {
  const rest = useRestCountdown()
  if (!rest || rest.leftSec === 0) {
    if (next === undefined) return null
    // The same height as the rest running, so nothing below moves when it starts.
    return (
      <div className="mt-2 flex h-12 items-center rounded-xl bg-surface-2 px-3">
        <p className="min-w-0 flex-1 truncate text-xs text-ink-2 tabular-nums">{nextRestText(next)}</p>
      </div>
    )
  }
  return (
    <div role="timer" aria-label="Descanso" className="mt-2 overflow-hidden rounded-xl bg-surface-2">
      <div className="flex items-center gap-1 py-1 pr-1 pl-3">
        <p className="min-w-0 flex-1 text-xs text-ink-2">
          Descanso <span className="ml-1 text-base font-semibold text-ink tabular-nums">{formatClock(rest.leftSec)}</span>
        </p>
        <Button size="sm" variant="ghost" className="px-2" aria-label="Menos 15 segundos" onClick={() => addRest(-15)}>
          −15s
        </Button>
        <Button size="sm" variant="ghost" className="px-2" aria-label="Mais 15 segundos" onClick={() => addRest(15)}>
          +15s
        </Button>
        <Button size="sm" variant="ghost" className="px-2" onClick={stopRest}>
          Pular
        </Button>
      </div>
      <div className="h-1 bg-accent/20">
        <div className="h-full bg-accent" style={{ width: `${rest.progress * 100}%` }} />
      </div>
    </div>
  )
}

/** The workout's exercises, to go to another one (a busy machine). */
function ExerciseSheet({ exercises, onPick, onClose }: { exercises: ExerciseLine[]; onPick: (setKey: string) => void; onClose: () => void }) {
  return (
    <Modal open title="Exercícios do treino" onClose={onClose}>
      <ul className="space-y-1.5">
        {exercises.map((exercise) => (
          <li key={exercise.key}>
            <button
              type="button"
              disabled={!exercise.next}
              aria-current={exercise.current || undefined}
              onClick={() => exercise.next && onPick(exercise.next)}
              className={cx(
                'flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface-2 px-3 py-2 text-left transition active:scale-[0.98] disabled:opacity-60',
                exercise.current && 'ring-2 ring-accent-ink',
              )}
            >
              <span className="min-w-0 flex-1 text-sm font-medium">{exercise.name}</span>
              <span className="shrink-0 text-xs text-muted tabular-nums">
                {exercise.done === exercise.total ? 'feito' : `${exercise.done} de ${exercise.total}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

/** What to start today, or what was done. */
function NoWorkout({ today, sessions }: { today: DayKey; sessions: WorkoutSession[] }) {
  const navigate = useNavigate()
  const todays = useTodayTemplate(today)
  const templates = useTemplates()
  // Started here, it shows here: no need to go to the app.
  const start = useStartWorkout(() => undefined)
  const [picking, setPicking] = useState(false)
  if (todays === undefined || !templates) {
    return (
      <Widget id="workout">
        <SkeletonLines lines={2} />
      </Widget>
    )
  }
  const done = sessions.find((session) => session.date === today && session.endedAt)
  // One more workout today is another matter: the day's is done, unless another is scheduled.
  const next = done && !todays?.plan ? undefined : todays
  const sets = next?.template.exercises.reduce((total, exercise) => total + exercise.sets.length, 0)
  return (
    <Widget id="workout" folded={next ? next.template.name : done ? `${done.name} feito` : undefined}>
      {next ? (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 font-semibold">{next.template.name}</p>
            <p className="text-xs text-ink-2">
              {next.plan ? `Planejado para hoje${next.plan.time ? ` às ${next.plan.time}` : ''}` : 'Próxima ficha'} ·{' '}
              {sets === 1 ? '1 série' : `${sets} séries`}
            </p>
          </div>
          <Button size="sm" variant="primary" onClick={() => void start(next.template)}>
            <Play size={14} /> Começar
          </Button>
        </div>
      ) : done ? (
        <DoneToday session={done} />
      ) : (
        <p className="text-sm text-muted">Nenhuma ficha de treino ainda.</p>
      )}
      <WidgetFoot>
        <button type="button" className={cx(FOOT_ACTION, 'text-ink-2')} onClick={() => setPicking(true)}>
          <span className="truncate">{next ? 'Escolher outro' : 'Começar um treino'}</span>
        </button>
        <button type="button" className={cx(FOOT_ACTION, 'text-ink-2')} onClick={() => navigate(done && !next ? `/treinos/sessao/${done.id}` : '/treinos')}>
          <span className="truncate">{done && !next ? 'Ver o treino' : 'Ver treinos'}</span>
          <ChevronRight size={16} aria-hidden className="shrink-0" />
        </button>
      </WidgetFoot>
      {picking && (
        <TemplateSheet
          templates={templates}
          onClose={() => setPicking(false)}
          onPick={(template) => {
            setPicking(false)
            void start(template)
          }}
        />
      )}
    </Widget>
  )
}

function DoneToday({ session }: { session: WorkoutSession }) {
  const { sets, durationMs } = summarize(session)
  return (
    <div>
      <p className="font-semibold">{session.name} feito 🎉</p>
      <p className="text-xs text-ink-2">
        {[sets === 1 ? '1 série' : `${sets} séries`, durationMs !== undefined && formatDuration(durationMs)].filter(Boolean).join(' · ')}
      </p>
    </div>
  )
}

function TemplateSheet({
  templates,
  onPick,
  onClose,
}: {
  templates: WorkoutTemplate[]
  onPick: (template?: WorkoutTemplate) => void
  onClose: () => void
}) {
  const row = 'flex min-h-12 w-full items-center gap-3 rounded-xl bg-surface-2 px-3 py-2 text-left transition active:scale-[0.98]'
  return (
    <Modal open title="Começar qual treino?" onClose={onClose}>
      <ul className="space-y-1.5">
        {templates.map((template) => (
          <li key={template.id}>
            <button type="button" className={row} onClick={() => onPick(template)}>
              <span className="min-w-0 flex-1 text-sm font-medium">{template.name}</span>
              <span className="shrink-0 text-xs text-muted">
                {template.exercises.length === 1 ? '1 exercício' : `${template.exercises.length} exercícios`}
              </span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" className={row} onClick={() => onPick()}>
            <span className="min-w-0 flex-1 text-sm font-medium">Treino livre</span>
            <span className="shrink-0 text-xs text-muted">vazio</span>
          </button>
        </li>
      </ul>
    </Modal>
  )
}
