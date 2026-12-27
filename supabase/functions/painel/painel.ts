// The user's day for the Kindle's panel (the painel-kindle project): the same summary the old phone on the
// desk shows (../phonebox), with the week's workouts and what it takes to mark a task, a habit or a glass
// of water there and, when it asks for them, NoneFit's "Agora" (now.ts) and a month of NoneTask's calendar
// (month.ts). The panel can't sign in, so it has a key of its own, and the function keeps only its SHA-256.
import { dayIn, shiftDay } from '../mcp/dates.ts'
import { hasKey, json, shortTitle, summary, type Config, type DayData, type Reader, type Summary } from '../phonebox/phonebox.ts'
import { marksFrom, take, type Store } from './marks.ts'
import { isMonth, monthOf, type Month } from './month.ts'
import { steps, type Step } from './now.ts'
import type { MoreReader } from './supabase.ts'

export interface WeekDay {
  dia: string
  itens: { tipo: string; titulo: string; hora?: string; feito?: true }[]
}

export type PanelDay = Omit<Summary, 'treino'> & {
  treino: Summary['treino'] & { semana: WeekDay[] }
  /** What is worth doing now, the most urgent first. */
  agora?: Step[]
  mes?: Month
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
  return { ...day, treino: { ...day.treino, semana: week(today, data.agenda) } }
}

/**
 * GET, with the key in X-Chave: today, for the panel. POST {"marcas": […]}: the same, after writing what was marked.
 * With ?agora=1, also what is worth doing now; with ?mes=2026-12, that month's calendar.
 */
export async function handle(req: Request, config: Config, read: Reader, store: Store, more: MoreReader): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST') return json({ erro: 'Use GET ou POST' }, 405)
  if (!(await hasKey(req, config.keyHash))) return json({ erro: 'Chave inválida' }, 401)
  const now = (config.now ?? (() => new Date()))()
  const marks = req.method === 'POST' ? marksFrom(await req.json().catch(() => undefined), now.getTime()) : []
  if (!marks) return json({ erro: 'Não entendi as marcas' }, 400)
  const asked = new URL(req.url).searchParams
  const month = asked.get('mes')
  if (month !== null && !isMonth(month)) return json({ erro: 'Não entendi o mês' }, 400)
  try {
    for (const mark of marks) await take(mark, store)
    const today = dayIn(now)
    const [data, doing, days] = await Promise.all([read(today), asked.get('agora') === '1' ? more.now(today) : undefined, month ? more.month(month, today) : undefined])
    return json({
      ...panelDay(today, data),
      ...(doing && { agora: steps(today, data, doing, now.getTime()) }),
      ...(month && days && { mes: monthOf(month, today, days, data) }),
    } satisfies PanelDay)
  } catch (error) {
    // The panel sends the same marks again: the ones already written change nothing.
    console.error(error)
    return json({ erro: 'Não deu para falar com o banco agora' }, 500)
  }
}
