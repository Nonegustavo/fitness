// NoneFit's "Agora" (src/features/today/now.ts), by the app's own rules and in its own words, without the
// app's database and screens; rules.test.ts holds the two together. The app shows only the most urgent thing,
// and a panel may have room for what comes after it: here they all come, in the same order.
import { clock, shiftDay, zonedTime } from '../mcp/dates.ts'
import { isMet, weeklyTimes } from '../phonebox/habits.ts'
import { formatMl, WATER_GOAL_ML, type DayData } from '../phonebox/phonebox.ts'
import type { NewGoals } from './goals.ts'

/** What it goes by, besides what the day already has. */
export interface NowData {
  /** The gym workout in progress. */
  active?: { id: string; name: string }
  /** The days with a weigh-in, and the meals logged, since a week ago. */
  weighed: string[]
  meals: { date: string; meal: string }[]
  /** How much the favorite glass holds. */
  glassMl?: number
  journaled: boolean
  /** Today's activities. */
  activities: Activity[]
  /** The times set for the reminders ("08:00"). */
  reminders?: { weighIn?: string; lunch?: string; dinner?: string } | null
  /** What this week's check-in proposes. */
  goals?: NewGoals
}

export interface Activity {
  id: string
  sport: string
  subSport?: string | null
  title?: string | null
  startTime: number
  elapsedSec: number
  notes?: string | null
  effort?: number | null
}

export interface Step {
  /** What it is about, for the icon. */
  sobre: 'treino' | 'pesagem' | 'corrida' | 'refeicao' | 'agua' | 'metas' | 'habitos' | 'diario'
  /** Of a workout: gym, run… */
  tipo?: string
  quando: 'Agora' | 'Mais tarde' | 'Próximo treino'
  titulo: string
  detalhe?: string
  /** What there is to do about it: a screen of the app, or a glass of water. */
  botao: { texto: string; abre: string } | { texto: string; ml: number }
}

/** The app's address, public in this repository's README. */
export const APP = 'https://nonegustavo.github.io/fitness/#'

const MINUTE = 60_000
const SOON_MS = 90 * MINUTE
const LATE_MS = 60 * MINUTE
const COMMENT_MS = 12 * 60 * MINUTE
const WATER_BEHIND_ML = 500
const WATER_DAY = { from: 7, to: 22 }
/** How far ahead the next workout is looked for. */
const AHEAD = 6

const minutesOf = (time: string): number => {
  const [hour, minute] = time.split(':').map(Number)
  return (hour || 0) * 60 + (minute || 0)
}

/** "em 40 min", "em 1 h 20", "em 3 h". */
function inTime(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE))
  if (minutes < 60) return `em ${minutes} min`
  const rest = minutes % 60
  return rest >= 5 ? `em ${Math.floor(minutes / 60)} h ${String(rest).padStart(2, '0')}` : `em ${Math.floor(minutes / 60)} h`
}

const RUNS: Record<string, string> = { treadmill: 'Esteira', trail: 'Corrida em trilha', track: 'Corrida na pista', indoorRunning: 'Corrida indoor' }
/** What a run without a title is called. */
const runName = ({ title, subSport }: Activity): string => title ?? (subSport && RUNS[subSport]) ?? 'Corrida'

const MEALS = [
  { meal: 'breakfast', name: 'café da manhã', time: '07:30' },
  { meal: 'lunch', name: 'almoço', time: '12:30' },
  { meal: 'dinner', name: 'jantar', time: '20:00' },
] as const

const whole = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const signed = (value: number): string => `${value > 0 ? '+' : '−'}${whole.format(Math.abs(value))}`
const weekdays = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' })
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** All that is worth doing, the most urgent first: the first one is what the app's "Agora" says. None: all is done. */
export function steps(today: string, day: DayData, more: NowData, now: number): Step[] {
  const minutes = minutesOf(clock(now))
  const out: Step[] = []
  if (more.active)
    out.push({
      sobre: 'treino',
      tipo: 'gym',
      quando: 'Agora',
      titulo: `${more.active.name} em andamento`,
      detalhe: 'Continue de onde parou',
      botao: { texto: 'Continuar', abre: `${APP}/treinos/sessao/${more.active.id}` },
    })

  const planned = day.agenda
    .filter(({ id }) => id >= today && id <= shiftDay(today, AHEAD))
    .flatMap(({ id: date, items }) => (Array.isArray(items) ? items : []).map((item) => ({ ...item, date, at: item.time ? zonedTime(date, item.time) : Infinity })))
    .filter(({ status, kind }) => status === 'planned' && kind !== 'rest')
    .sort((a, b) => a.date.localeCompare(b.date) || (a.at === b.at ? 0 : a.at - b.at))
  const workout = ({ kind, title, time, date, at }: (typeof planned)[number], quando: Step['quando']): Step => ({
    sobre: 'treino',
    tipo: kind,
    quando,
    titulo: `${title}${time ? ` às ${time}` : ''}`,
    detalhe: !time ? 'Sem horário marcado' : at > now ? `Começa ${inTime(at - now)}` : `Era para as ${time}`,
    // In the app a gym workout starts right there. From a panel, its page.
    botao: { texto: 'Detalhes', abre: `${APP}/calendario?dia=${date}` },
  })
  const ahead = planned.filter(({ date }) => date === today)
  out.push(...ahead.filter(({ at }) => at - SOON_MS <= now && now <= at + LATE_MS).map((item) => workout(item, 'Agora')))

  const { reminders } = more
  const weighUntil = Math.max(minutesOf('11:00'), reminders?.weighIn ? minutesOf(reminders.weighIn) + 120 : 0)
  if (!more.weighed.includes(today) && more.weighed.some((date) => date < today) && minutes >= minutesOf('05:00') && minutes < weighUntil)
    out.push({ sobre: 'pesagem', quando: 'Agora', titulo: 'Pesagem de hoje', detalhe: 'Ainda não há pesagem hoje', botao: { texto: 'Registrar', abre: `${APP}/corpo?novo=peso` } })

  const run = more.activities
    .filter(({ sport, subSport, notes, effort }) => sport === 'running' && subSport !== 'strengthTraining' && !notes?.trim() && !effort)
    .sort((a, b) => b.startTime - a.startTime)[0]
  if (run && now - (run.startTime + run.elapsedSec * 1000) < COMMENT_MS)
    out.push({
      sobre: 'corrida',
      quando: 'Agora',
      titulo: 'Como foi a corrida?',
      detalhe: `${runName(run)} · comentário e esforço para o treinador`,
      botao: { texto: 'Comentar', abre: `${APP}/treinos/atividades/${run.id}?comentar=1` },
    })

  for (const { meal, name, time } of MEALS) {
    const from = minutesOf((meal !== 'breakfast' && reminders?.[meal]) || time)
    const logged = more.meals.filter((each) => each.meal === meal)
    if (minutes < from || minutes >= from + 150 || logged.some(({ date }) => date === today) || !logged.some(({ date }) => date < today)) continue
    out.push({
      sobre: 'refeicao',
      quando: 'Agora',
      titulo: `Registrar o ${name}`,
      detalhe: 'Nada registrado ainda',
      botao: { texto: 'Adicionar', abre: `${APP}/alimentacao/adicionar?refeicao=${meal}&data=${today}` },
    })
  }

  const hour = minutes / 60
  const goal = day.waterGoalMl ?? WATER_GOAL_ML
  const drunk = day.water.reduce((sum, { ml }) => sum + (Number(ml) || 0), 0)
  const expected = goal * Math.min(1, Math.max(0, (hour - WATER_DAY.from) / (WATER_DAY.to - WATER_DAY.from)))
  if (goal > 0 && hour >= 9 && hour < 22 && drunk < expected - WATER_BEHIND_ML) {
    const ml = more.glassMl ?? 250
    out.push({
      sobre: 'agua',
      quando: 'Agora',
      titulo: 'Água abaixo do ritmo',
      detalhe: `${formatMl(drunk)} de ${formatMl(goal)}; a esta hora seriam ${formatMl(Math.round(expected / 50) * 50)}`,
      botao: { texto: formatMl(ml), ml },
    })
  }

  // The new targets wait all week. Only its first two days bring them up.
  if (more.goals && new Date(`${today}T12:00:00Z`).getUTCDay() <= 1) {
    const { kcal, delta } = more.goals
    out.push({
      sobre: 'metas',
      quando: 'Agora',
      titulo: 'Revisar as metas da semana',
      detalhe: delta ? `Proposta: ${whole.format(kcal)} kcal por dia (${signed(delta)}), pelo seu gasto e a meta de peso` : 'Proposta: proteína e gorduras ajustadas ao seu peso',
      botao: { texto: 'Revisar', abre: `${APP}/alimentacao` },
    })
  }

  out.push(...ahead.filter(({ at }) => at - SOON_MS > now).map((item) => workout(item, 'Mais tarde')))

  if (minutes >= minutesOf('19:00')) {
    const logs = new Map(day.habitLogs.filter(({ date }) => date === today).map((log) => [log.habitId, log]))
    const left = day.habits
      .filter((habit) => habit.polarity === 'good' && habit.archived !== 1 && habit.startDate <= today && weeklyTimes(habit) === undefined)
      .filter((habit) => logs.get(habit.id)?.skipped !== 1 && !isMet(habit, logs.get(habit.id)?.value))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map(({ name }) => name)
    if (left.length)
      out.push({
        sobre: 'habitos',
        quando: 'Agora',
        titulo: left.length === 1 ? `Falta 1 hábito: ${left[0]}` : `Faltam ${left.length} hábitos`,
        detalhe: left.length === 1 ? 'Ainda dá tempo hoje' : left.slice(0, 3).join(', ') + (left.length > 3 ? '…' : ''),
        botao: { texto: 'Marcar', abre: `${APP}/habitos` },
      })
  }

  if (minutes >= minutesOf('21:00') && !more.journaled)
    out.push({ sobre: 'diario', quando: 'Agora', titulo: 'Como foi o dia?', detalhe: 'Humor, energia e o que marcou o dia', botao: { texto: 'Escrever', abre: `${APP}/diario` } })

  const next = planned.find(({ date }) => date > today)
  if (next) {
    const when = next.date === shiftDay(today, 1) ? 'Amanhã' : capital(weekdays.format(new Date(`${next.date}T12:00:00Z`)))
    out.push({
      sobre: 'treino',
      tipo: next.kind,
      quando: 'Próximo treino',
      titulo: `${when}: ${next.title}${next.time ? ` às ${next.time}` : ''}`,
      // With something before it, not everything is done.
      ...(out.length ? {} : { detalhe: 'Tudo em dia por agora' }),
      botao: { texto: 'Detalhes', abre: `${APP}/calendario?dia=${next.date}` },
    })
  }
  return out
}
