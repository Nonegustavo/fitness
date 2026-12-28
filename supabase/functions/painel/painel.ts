// The user's day for the Kindle's panel (the painel-kindle project): the same summary the old phone on the
// desk shows (../phonebox), with the week's workouts and what it takes to mark a task, a habit or a glass
// of water there. When it asks for them, also NoneFit's "Agora" (now.ts), nights (sleep.ts), weight
// (weight.ts) and the day's analysis, and a month of NoneTask's calendar (month.ts). The panel can't sign
// in, so it has a key of its own, and the function keeps only its SHA-256.
import { clock, dayIn, shiftDay } from '../mcp/dates.ts'
import { hasKey, json, shortTitle, summary, type Config, type DayData, type Reader, type Summary } from '../phonebox/phonebox.ts'
import { marksFrom, ownSignifiers, take, type Store } from './marks.ts'
import { isMonth, monthOf, type Month } from './month.ts'
import { steps, type Step } from './now.ts'
import { sleepOf, tonightEnds, type Sleep } from './sleep.ts'
import type { MoreReader } from './supabase.ts'
import { weightOf, type Weight } from './weight.ts'

export interface WeekDay {
  dia: string
  itens: { tipo: string; titulo: string; hora?: string; feito?: true }[]
}

/** What Claude wrote of a day, as it wrote it: paragraphs, "- " lists and **bold**. */
export interface Analysis {
  dia: string
  hora: string
  texto: string
}

export type PanelDay = Omit<Summary, 'treino'> & {
  treino: Summary['treino'] & { semana: WeekDay[] }
  /** The signifiers the user created that a new line can start with. */
  modificadores?: string[]
  /** What is worth doing now, the most urgent first. */
  agora?: Step[]
  mes?: Month
  sono?: Sleep
  /** Null: no weigh-in, and no analysis of today or yesterday. */
  peso?: Weight | null
  analise?: Analysis | null
  /** The new lines that are now in NoneTask, by their ids. The panel keeps the others, to send again. */
  anotadas?: string[]
}

/** Today and the six days after it, a day without workouts too. */
function week(today: string, agenda: DayData['agenda']): WeekDay[] {
  const byDay = new Map(agenda.map(({ id, items }) => [id, Array.isArray(items) ? items : []]))
  return Array.from({ length: 7 }, (_, i) => shiftDay(today, i)).map((dia) => ({
    dia,
    itens: (byDay.get(dia) ?? [])
      .filter(({ kind, status }) => kind !== 'rest' && status !== 'missed')
      .map((item) => ({ tipo: item.kind, titulo: shortTitle(item), ...(item.time && { hora: item.time }), ...(item.status === 'done' && { feito: true as const }) })),
  }))
}

export function panelDay(today: string, data: DayData): PanelDay {
  const day = summary(today, data, true)
  const signifiers = ownSignifiers(data.signifiers)
  return { ...day, treino: { ...day.treino, semana: week(today, data.agenda) }, ...(signifiers.length && { modificadores: signifiers }) }
}

/**
 * GET, with the key in X-Chave: today, for the panel. POST {"marcas": […]}: the same, after writing what was marked.
 * With ?agora=1, also what is worth doing now; with ?mes=2026-12, that month's calendar; with ?sono=1, ?peso=1 or
 * ?analise=1, the nights, the weight or the day's analysis.
 */
export async function handle(req: Request, config: Config, read: Reader, store: Store, more: MoreReader): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST') return json({ erro: 'Use GET ou POST' }, 405)
  if (!(await hasKey(req, config.keyHash))) return json({ erro: 'Chave inválida' }, 401)
  const now = (config.now ?? (() => new Date()))()
  const marks = req.method === 'POST' ? marksFrom(await req.json().catch(() => undefined), now.getTime()) : []
  if (!marks) return json({ erro: 'Não entendi as marcas' }, 400)
  const asked = new URL(req.url).searchParams
  const wants = (what: string) => asked.get(what) === '1'
  const month = asked.get('mes')
  if (month !== null && !isMonth(month)) return json({ erro: 'Não entendi o mês' }, 400)
  try {
    for (const mark of marks) await take(mark, store)
    const today = dayIn(now)
    const morning = tonightEnds(today, now.getTime())
    const [data, doing, days, nights, weights, written] = await Promise.all([
      read(today),
      wants('agora') ? more.now(today) : undefined,
      month ? more.month(month, today) : undefined,
      wants('sono') ? more.sleep(morning) : undefined,
      wants('peso') ? more.weight(today) : undefined,
      wants('analise') ? more.analysis(today) : undefined,
    ])
    const lines = marks.filter(({ tipo }) => tipo === 'linha').map(({ id }) => id)
    return json({
      ...panelDay(today, data),
      ...(doing && { agora: steps(today, data, doing, now.getTime()) }),
      ...(month && days && { mes: monthOf(month, today, days, data) }),
      ...(nights && { sono: sleepOf(today, morning, nights) }),
      ...(weights && { peso: weightOf(today, weights) }),
      ...(wants('analise') && { analise: written ? { dia: written.id, hora: clock(written.createdAt), texto: written.text } : null }),
      ...(lines.length && { anotadas: lines }),
    } satisfies PanelDay)
  } catch (error) {
    // The panel sends the same marks again: the ones already written change nothing.
    console.error(error)
    return json({ erro: 'Não deu para falar com o banco agora' }, 500)
  }
}
