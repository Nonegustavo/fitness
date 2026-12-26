// What the connector writes: the food and water the user tells Claude about, logged as the app itself
// logs them (FoodLog and WaterLog in src/db/types.ts), from Claude's estimates or from the user's own
// foods and saved meals (foods.ts). Only new records, never a change to one that
// exists: the database lets another app add these two collections (and the foods' last amounts, foods.ts)
// (supabase/migrations/20261209000000_oauth_read_and_log.sql). Pure, so the tests run it in Node.
import { clock, dayIn, dayText, isClock, isDayKey, shiftDay, zonedTime } from './dates.ts'
import { amountText, type Portion } from './foods.ts'

/** The app's meals (MealKey in src/db/types.ts) by the names Claude uses, with their usual time. */
export const MEALS = {
  cafe_da_manha: { key: 'breakfast', label: 'Café da manhã', usual: '08:00' },
  lanche_da_manha: { key: 'morningSnack', label: 'Lanche da manhã', usual: '10:30' },
  almoco: { key: 'lunch', label: 'Almoço', usual: '12:30' },
  lanche_da_tarde: { key: 'snack', label: 'Lanche da tarde', usual: '16:00' },
  jantar: { key: 'dinner', label: 'Jantar', usual: '20:00' },
  ceia: { key: 'supper', label: 'Ceia', usual: '22:30' },
} as const

export type MealName = keyof typeof MEALS

const isMeal = (value: unknown): value is MealName =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(MEALS, value)

/** The meal that usually happens at `time` (HH:MM), as the app's mealAt() (src/features/food/nutrition.ts) decides it. */
export function mealAt(time: string): MealName {
  const [hours, minutes] = time.split(':').map(Number)
  const total = hours * 60 + minutes
  if (total < 9 * 60 + 30) return 'cafe_da_manha'
  if (total < 11 * 60 + 30) return 'lanche_da_manha'
  if (total < 15 * 60) return 'almoco'
  if (total < 18 * 60 + 30) return 'lanche_da_tarde'
  if (total < 22 * 60) return 'jantar'
  return 'ceia'
}

/** How far back Claude may log: a meal forgotten in the last weeks, not an old diary. */
export const MAX_DAYS_BACK = 30
/** The app's own limits: the amount in the food form (MAX_AMOUNT) and one water log (MAX_WATER_ML). */
export const MAX_GRAMS = 5000
export const MAX_WATER_ML = 5000
export const MAX_ITEMS = 30
const MAX_NAME = 80

/**
 * The foodId of an entry with no food behind it, the app's QUICK_FOOD_ID (src/features/food/quick.ts):
 * nothing looks it up, and the entry keeps its own values, as Claude estimated them.
 */
export const QUICK_FOOD_ID = 'quick'

/** A record to add: the server's row (RemoteRecord in src/sync/engine.ts) without its timestamp. */
export interface NewRecord {
  collection: 'foodLogs' | 'waterLogs' | 'workoutTemplates' | 'workoutPlans' | 'exercises'
  id: string
  data: Record<string, unknown>
}

/** Grams, except kcal: the app's Nutrients. */
export interface Nutrients {
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
}

export interface MealItem {
  name: string
  /** Grams, or portions when `unit` is "portion". */
  grams: number
  nutrients: Nutrients
  /** The food behind it: "taco:123" or the id of the user's food; none for an item Claude estimated. */
  foodId?: string
  unit?: 'portion'
  /** The portion it was counted by ("1 fatia", 25 g), as the app keeps it. */
  portion?: Portion
}

/** An item to take from one of the user's foods: its id and, when said, the amount. */
export interface FoodRef {
  foodId: string
  grams?: number
  portions?: number
}

/** How many portions one item may be: a lot of slices, not a typo of grams. */
export const MAX_PORTIONS = 50

/** When something was eaten or drunk: the day, the time as said (HH:MM) and the instant it is. */
interface Moment {
  date: string
  clock: string
  time: number
}

export interface MealEntry extends Moment {
  meal: MealName
  items: MealItem[]
}

/** What registrar_refeicao asked, before the user's foods are looked up: estimated items and foods to take. */
export interface MealRequest extends Moment {
  meal: MealName
  /** A saved meal, by its id or its name. */
  savedMeal?: string
  items: (MealItem | FoodRef)[]
}

export const isFoodRef = (item: MealItem | FoodRef): item is FoodRef => !('nutrients' in item)

/** The request as an entry when it needs nothing from the user's foods: every item estimated, no saved meal. */
export function estimatedMeal(request: MealRequest): MealEntry | undefined {
  if (request.savedMeal !== undefined) return undefined
  const items = request.items.filter((item): item is MealItem => !isFoodRef(item))
  return items.length === request.items.length ? { date: request.date, clock: request.clock, time: request.time, meal: request.meal, items } : undefined
}

export interface WaterEntry extends Moment {
  ml: number
}

/** The day asked (today by default) and its time, checked; a message for Claude when they don't make one. */
function momentOf(input: Record<string, unknown>, now: Date, timeFor: (date: string, today: string) => string): Moment | string {
  const today = dayIn(now)
  const date = input.data ?? today
  if (typeof date !== 'string' || !isDayKey(date)) return 'A data vai no formato AAAA-MM-DD, como 2026-12-08.'
  if (date > today) return `${dayText(date)} ainda não chegou: hoje é ${dayText(today)} no horário de Brasília.`
  if (date < shiftDay(today, -MAX_DAYS_BACK)) {
    return `Só dá para registrar os últimos ${MAX_DAYS_BACK} dias por aqui. Para ${dayText(date)}, registre no app.`
  }
  const time = input.hora ?? timeFor(date, today)
  if (typeof time !== 'string' || !isClock(time)) return 'A hora vai no formato HH:MM, no horário de Brasília, como 12:30.'
  return { date, clock: time, time: zonedTime(date, time) }
}

/** A finite amount of 0 or more, to one decimal, as the app's photo analysis keeps them; undefined otherwise. */
const amount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 : undefined

const round1 = (value: number) => Math.round(value * 10) / 10

/** The arguments of registrar_refeicao as a request, or what is wrong with them. */
export function parseMeal(args: unknown, now: Date): MealRequest | string {
  const input = (args ?? {}) as Record<string, unknown>
  const items = input.itens ?? []
  const saved = input.refeicao_salva
  if (saved !== undefined && (typeof saved !== 'string' || !saved.trim())) return 'refeicao_salva é o id (ou o nome) de uma refeição salva, como a ler_alimentos mostra.'
  if (!Array.isArray(items)) return 'Mande os alimentos em "itens", um por alimento.'
  if (items.length === 0 && saved === undefined) return 'Mande os alimentos em "itens", um por alimento, ou uma refeicao_salva.'
  if (items.length > MAX_ITEMS) return `No máximo ${MAX_ITEMS} alimentos por registro.`
  const meal = input.refeicao
  if (meal !== undefined && !isMeal(meal)) return `A refeição é uma destas: ${Object.keys(MEALS).join(', ')}.`
  const moment = momentOf(input, now, (date, today) => {
    const usual = meal === undefined ? undefined : MEALS[meal].usual
    if (date !== today) return usual ?? '12:00'
    // Today: the meal's usual time once it has passed ("no almoço comi…", said at 15:00), or now.
    const current = clock(now.getTime())
    return usual !== undefined && usual < current ? usual : current
  })
  if (typeof moment === 'string') return moment

  const parsed: (MealItem | FoodRef)[] = []
  for (const raw of items) {
    const item = (raw ?? {}) as Record<string, unknown>
    if (item.alimento !== undefined) {
      const ref = parseRef(item)
      if (typeof ref === 'string') return ref
      parsed.push(ref)
      continue
    }
    const name = typeof item.nome === 'string' ? item.nome.trim().replace(/\s+/g, ' ') : ''
    if (!name) return 'Cada alimento precisa de um nome, ou do id de um alimento do app em "alimento".'
    if (name.length > MAX_NAME) return `O nome "${name.slice(0, 30)}…" é longo demais: no máximo ${MAX_NAME} letras.`
    if (item.porcoes !== undefined) return `Porções só valem com um alimento do app ("alimento"). Para ${name}, mande gramas.`
    const weighed = amount(item.gramas)
    if (!weighed || weighed > MAX_GRAMS) return `A quantidade de ${name} vai em gramas, de 1 a ${MAX_GRAMS}.`
    const grams = Math.max(Math.round(weighed), 1)
    const [protein, carbs, fat] = [item.proteina, item.carboidratos, item.gorduras].map(amount)
    if (protein === undefined || carbs === undefined || fat === undefined) {
      return `Faltam os macros de ${name}: proteina, carboidratos e gorduras, em gramas (0 quando não tiver).`
    }
    const fiber = item.fibras === undefined ? undefined : amount(item.fibras)
    if (item.fibras !== undefined && fiber === undefined) return `As fibras de ${name} vão em gramas.`
    const kcal = item.kcal === undefined ? round1(protein * 4 + carbs * 4 + fat * 9) : amount(item.kcal)
    if (kcal === undefined) return `As calorias de ${name} vão em kcal, ou ficam de fora para virem dos macros.`
    // What can't be: more macros than food, or more energy than pure fat has.
    if (protein + carbs + fat + (fiber ?? 0) > grams * 1.05 + 1) {
      return `Os macros de ${name} somam mais que os ${grams} g. Confira a quantidade e os valores.`
    }
    if (kcal > grams * 9.5 + 10) return `${round1(kcal)} kcal é demais para ${grams} g de ${name}. Confira a quantidade e as calorias.`
    parsed.push({ name, grams, nutrients: { kcal, protein, carbs, fat, ...(fiber !== undefined && { fiber }) } })
  }
  return { ...moment, meal: meal ?? mealAt(moment.clock), ...(typeof saved === 'string' && { savedMeal: saved.trim() }), items: parsed }
}

/** An item that names one of the user's foods: its id and the amount, in grams or portions, when said. */
function parseRef(item: Record<string, unknown>): FoodRef | string {
  const foodId = typeof item.alimento === 'string' ? item.alimento.trim() : ''
  if (!foodId) return '"alimento" é o id de um alimento do app, como a ler_alimentos mostra (por exemplo, taco:3).'
  if (item.gramas !== undefined && item.porcoes !== undefined) return `Mande gramas ou porções de ${foodId}, não os dois.`
  if (item.gramas !== undefined) {
    const grams = amount(item.gramas)
    if (!grams || grams > MAX_GRAMS) return `A quantidade de ${foodId} vai em gramas, de 1 a ${MAX_GRAMS}.`
    return { foodId, grams: round1(grams) }
  }
  if (item.porcoes !== undefined) {
    const portions = amount(item.porcoes)
    if (!portions || portions > MAX_PORTIONS) return `As porções de ${foodId} vão de 0,1 a ${MAX_PORTIONS}.`
    return { foodId, portions: Math.round(portions * 100) / 100 }
  }
  return { foodId }
}

/** The arguments of registrar_agua as an entry, or what is wrong with them. */
export function parseWater(args: unknown, now: Date): WaterEntry | string {
  const input = (args ?? {}) as Record<string, unknown>
  const given = amount(input.ml)
  const ml = given === undefined ? 0 : Math.round(given)
  if (ml < 1 || ml > MAX_WATER_ML) return `A água vai em ml, de 1 a ${MAX_WATER_ML}.`
  const moment = momentOf(input, now, (date, today) => (date === today ? clock(now.getTime()) : '12:00'))
  if (typeof moment === 'string') return moment
  return { ...moment, ml }
}

/**
 * An id made from what is logged, formatted as a UUID (the app's ids are UUIDs): the same call sent
 * twice, as a retry after a lost answer, adds the record once.
 */
export async function contentId(parts: unknown[]): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts))))
  const hex = [...digest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0'))
  hex[6] = `5${hex[6][1]}` // version 5: made from a name
  hex[8] = ((parseInt(hex[8], 16) & 0x3f) | 0x80).toString(16) // the RFC 4122 variant
  const all = hex.join('')
  return `${all.slice(0, 8)}-${all.slice(8, 12)}-${all.slice(12, 16)}-${all.slice(16, 20)}-${all.slice(20)}`
}

/**
 * One food log per item, in the meal: an estimated item as the app's quick entry, one taken from the
 * user's foods with the food's id, unit and portion, as the app logs it.
 */
export function mealRecords(entry: MealEntry): Promise<NewRecord[]> {
  return Promise.all(
    entry.items.map(async (item, index) => ({
      collection: 'foodLogs' as const,
      id: await contentId([
        'foodLogs',
        entry.date,
        entry.time,
        entry.meal,
        index,
        item.name,
        item.grams,
        item.nutrients,
        ...(item.foodId === undefined ? [] : [item.foodId]),
      ]),
      data: {
        date: entry.date,
        meal: MEALS[entry.meal].key,
        time: entry.time,
        foodId: item.foodId ?? QUICK_FOOD_ID,
        name: item.name,
        grams: item.grams,
        ...(item.unit && { unit: item.unit }),
        ...(item.portion && { portion: item.portion }),
        nutrients: item.nutrients,
      },
    })),
  )
}

export async function waterRecord(entry: WaterEntry): Promise<NewRecord> {
  return {
    collection: 'waterLogs',
    id: await contentId(['waterLogs', entry.date, entry.time, entry.ml]),
    data: { date: entry.date, time: entry.time, ml: entry.ml },
  }
}

// --- What Claude reads back -------------------------------------------------------------------------

const number = (value: number, digits = 1) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(value)

/** "hoje (08/12/2026)", "ontem (07/12/2026)" or "05/12/2026". */
function dayName(date: string, today: string): string {
  if (date === today) return `hoje (${dayText(date)})`
  if (date === shiftDay(today, -1)) return `ontem (${dayText(date)})`
  return dayText(date)
}

const synced = (screen: string) =>
  `Aparece no app na próxima sincronização (com o app aberto, em até 1 minuto). Para corrigir ou apagar, é no app, em ${screen}. O resumo do dia só inclui o registro depois que o app salvar um resumo novo.`

/** How the answer starts: what was just added, or what a repeated call found there already. */
const opening = (fresh: boolean) => (fresh ? 'Registrado no app' : 'Nada mudou: o app já tinha um registro igual a este, no mesmo minuto')

/**
 * After a call that found its records there already: the same call sent twice is the usual reason, but
 * it may be a second glass in the same minute, which the ids can't tell from a retry.
 */
const again = (what: string) => `Se ele ${what} de novo, registre outra vez com a hora um minuto depois.`

export function mealMessage(entry: MealEntry, now: Date, fresh = true, notes: string[] = []): string {
  const total = entry.items.reduce(
    (sum, { nutrients }) => ({
      kcal: sum.kcal + nutrients.kcal,
      protein: sum.protein + nutrients.protein,
      carbs: sum.carbs + nutrients.carbs,
      fat: sum.fat + nutrients.fat,
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  )
  return [
    `${opening(fresh)}, em ${MEALS[entry.meal].label} de ${dayName(entry.date, dayIn(now))}, às ${entry.clock}:`,
    ...entry.items.map(
      (item) =>
        `- ${item.name}: ${amountText(item.grams, item.unit)}, ${number(item.nutrients.kcal, 0)} kcal`,
    ),
    `Total: ${number(total.kcal, 0)} kcal, ${number(total.protein)} g de proteína, ${number(total.carbs)} g de carboidratos e ${number(total.fat)} g de gorduras.`,
    ...(fresh ? [] : [again('comeu isso')]),
    ...notes,
    synced('Alimentação'),
  ].join('\n')
}

export function waterMessage(entry: WaterEntry, now: Date, fresh = true): string {
  return [
    `${opening(fresh)}: ${number(entry.ml, 0)} ml de água ${dayName(entry.date, dayIn(now))}, às ${entry.clock}.`,
    ...(fresh ? [] : [again('bebeu')]),
    synced('Água'),
  ].join('\n')
}
