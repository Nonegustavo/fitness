// The user's day for the Kindle's panel (the painel-kindle project): the same summary the old phone on the
// desk shows (../phonebox), with the week's workouts and what it takes to mark a task, a habit or a glass
// of water there. The panel can't sign in, so it has a key of its own, and the function keeps only its SHA-256.
import { dayIn, shiftDay } from '../mcp/dates.ts'
import { hasKey, json, shortTitle, summary, type Config, type DayData, type Reader, type Summary } from '../phonebox/phonebox.ts'
import { marksFrom, take, type Store } from './marks.ts'

export interface WeekDay {
  dia: string
  itens: { tipo: string; titulo: string; hora?: string; feito?: true }[]
}

export type PanelDay = Omit<Summary, 'treino'> & { treino: Summary['treino'] & { semana: WeekDay[] } }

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

/** GET, with the key in X-Chave: today, for the panel. POST {"marcas": […]}: the same, after writing what was marked. */
export async function handle(req: Request, config: Config, read: Reader, store: Store): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST') return json({ erro: 'Use GET ou POST' }, 405)
  if (!(await hasKey(req, config.keyHash))) return json({ erro: 'Chave inválida' }, 401)
  const now = (config.now ?? (() => new Date()))()
  const marks = req.method === 'POST' ? marksFrom(await req.json().catch(() => undefined), now.getTime()) : []
  if (!marks) return json({ erro: 'Não entendi as marcas' }, 400)
  try {
    for (const mark of marks) await take(mark, store)
    const today = dayIn(now)
    return json(panelDay(today, await read(today)))
  } catch (error) {
    // The panel sends the same marks again: the ones already written change nothing.
    console.error(error)
    return json({ erro: 'Não deu para falar com o banco agora' }, 500)
  }
}
