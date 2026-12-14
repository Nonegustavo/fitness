// The user's own foods, as the app knows them: the TACO table that ships with the app, the foods the user
// created ('foods'), the saved meals ('savedMeals') and each food's favorite mark and last amount
// ('foodPrefs'). Claude lists them (ler_alimentos) and logs from them (registrar_refeicao with
// `alimento` or `refeicao_salva`), so a logged food carries the food's own values and id, as one logged
// in the app does (logFood and logItems in src/features/food). Pure, so the tests run it in Node.
import tacoData from '../../../src/features/food/taco.json' with { type: 'json' }

/** Grams, except kcal and sodium (mg): the app's Nutrients. */
export interface FoodNutrients {
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  sodium?: number
  sugar?: number
  saturatedFat?: number
}

export interface Portion {
  label: string
  grams: number
}

/** A food ready to be logged; TACO and the user's foods look the same from here on (FoodItem in the app). */
export interface CatalogFood {
  /** "taco:123" or the id of the user's food. */
  id: string
  name: string
  /** Per 100 g (or 100 ml); per portion when `unit` is "portion". */
  per100: FoodNutrients
  portions: Portion[]
  unit?: 'portion'
  mine: boolean
}

/** A food's favorite mark and last use (FoodPref in the app). */
export interface FoodPrefData {
  favorite?: number
  lastGrams?: number
  lastUsedAt?: number
  [key: string]: unknown
}

export interface SavedMealItem {
  foodId: string
  name: string
  grams: number
  unit?: 'portion'
  portion?: Portion
  nutrients: FoodNutrients
}

export interface SavedMeal {
  id: string
  name: string
  items: SavedMealItem[]
}

type TacoRow = [id: number, name: string, category: number, kcal: number, protein: number, carbs: number, fat: number, fiber: number | null]
const taco = tacoData as unknown as { categories: string[]; foods: TacoRow[] }

const OPTIONAL = ['fiber', 'sodium', 'sugar', 'saturatedFat'] as const

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** The app's Nutrients out of a stored object; undefined when kcal or a macro is missing. */
export function nutrientsOf(value: unknown): FoodNutrients | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (![raw.kcal, raw.protein, raw.carbs, raw.fat].every(finite)) return undefined
  const result: FoodNutrients = { kcal: raw.kcal as number, protein: raw.protein as number, carbs: raw.carbs as number, fat: raw.fat as number }
  for (const key of OPTIONAL) if (finite(raw[key])) result[key] = raw[key] as number
  return result
}

function portionOf(value: unknown): Portion | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const { label, grams } = value as Record<string, unknown>
  return typeof label === 'string' && finite(grams) && grams > 0 ? { label, grams } : undefined
}

/** The app's multiply(): every nutrient the food has, times `factor`. */
export function multiply(nutrients: FoodNutrients, factor: number): FoodNutrients {
  const result: FoodNutrients = {
    kcal: nutrients.kcal * factor,
    protein: nutrients.protein * factor,
    carbs: nutrients.carbs * factor,
    fat: nutrients.fat * factor,
  }
  for (const key of OPTIONAL) if (nutrients[key] !== undefined) result[key] = (nutrients[key] as number) * factor
  return result
}

/** The app's nutrientsFor(): an amount in grams, or in portions for a food measured in portions. */
export const nutrientsFor = (food: Pick<CatalogFood, 'per100' | 'unit'>, amount: number): FoodNutrients =>
  food.unit === 'portion' ? multiply(food.per100, amount) : multiply(food.per100, amount / 100)

export const TACO_FOODS: CatalogFood[] = taco.foods.map(([id, name, , kcal, protein, carbs, fat, fiber]) => ({
  id: `taco:${id}`,
  name,
  per100: { kcal, protein, carbs, fat, ...(fiber !== null && { fiber }) },
  portions: [],
  mine: false,
}))

/** One of the user's foods out of its stored record; undefined when it lacks a name or its values. */
export function customFood(id: string, data: Record<string, unknown>): CatalogFood | undefined {
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const per100 = nutrientsOf(data.per100)
  if (!name || !per100) return undefined
  const portions = Array.isArray(data.portions) ? data.portions.map(portionOf).filter((p): p is Portion => p !== undefined) : []
  return { id, name, per100, portions, ...(data.unit === 'portion' && { unit: 'portion' as const }), mine: true }
}

/** The user's foods plus TACO, without the TACO foods the user replaced with their own version (catalogOf in the app). */
export function catalogOf(custom: { id: string; data: Record<string, unknown> }[]): CatalogFood[] {
  const replaced = new Set(custom.flatMap(({ data }) => (typeof data.basedOn === 'string' ? [data.basedOn] : [])))
  const mine = custom.map(({ id, data }) => customFood(id, data)).filter((food): food is CatalogFood => food !== undefined)
  return [...mine, ...TACO_FOODS.filter((food) => !replaced.has(food.id))]
}

/** A saved meal out of its stored record; undefined when it has no name or no usable item. */
export function savedMealOf(id: string, data: Record<string, unknown>): SavedMeal | undefined {
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  if (!name || !Array.isArray(data.items)) return undefined
  const items: SavedMealItem[] = []
  for (const raw of data.items) {
    if (raw === null || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const nutrients = nutrientsOf(item.nutrients)
    if (typeof item.foodId !== 'string' || typeof item.name !== 'string' || !finite(item.grams) || item.grams <= 0 || !nutrients) continue
    const portion = portionOf(item.portion)
    items.push({
      foodId: item.foodId,
      name: item.name,
      grams: item.grams,
      ...(item.unit === 'portion' && { unit: 'portion' as const }),
      ...(portion && { portion }),
      nutrients,
    })
  }
  return items.length > 0 ? { id, name, items } : undefined
}

/** Accent- and punctuation-free lowercase, so "Feijão, carioca" matches "feijao carioca" (normalize in the app). */
export const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim()

/** Whether every word of `query` is in `text`. */
export const matches = (text: string, words: string[]) => {
  const normal = normalize(text)
  return words.every((word) => normal.includes(word))
}

/**
 * The foods that match, best first, as the app's search ranks them: favorites, then foods already used,
 * then names starting with the first word, whole words and shorter names.
 */
export function searchFoods(catalog: CatalogFood[], query: string, prefs: Map<string, FoodPrefData>, limit: number): CatalogFood[] {
  const words = normalize(query).split(' ').filter(Boolean)
  if (words.length === 0) return []
  const scored: [number, CatalogFood][] = []
  for (const food of catalog) {
    const text = normalize(food.name)
    if (!words.every((word) => text.includes(word))) continue
    let score = text.startsWith(words[0]) ? 10 : 0
    for (const word of words) if (` ${text} `.includes(` ${word} `)) score += 2
    const pref = prefs.get(food.id)
    if (pref?.favorite) score += 20
    if (pref?.lastUsedAt) score += 12
    if (food.mine) score += 1
    score -= text.length / 40
    scored.push([score, food])
  }
  return scored
    .sort((a, b) => b[0] - a[0])
    .slice(0, limit)
    .map(([, food]) => food)
}

/**
 * The amount to log when Claude doesn't give one, as one tap in the app adds it (usualAmount): the amount
 * used last time, or one portion, or 100 g. Counted by the food's first portion when it has one.
 */
export function usualAmount(food: CatalogFood, lastGrams?: number): { grams: number; portion?: Portion } {
  const portion = food.unit === 'portion' ? undefined : food.portions[0]
  const last = finite(lastGrams) && lastGrams > 0 ? lastGrams : undefined
  return { grams: last ?? (food.unit === 'portion' ? 1 : (portion?.grams ?? 100)), ...(portion && { portion }) }
}

// --- What Claude reads --------------------------------------------------------------------------------

const number = (value: number, digits = 1) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(value)

/** "150 g", "1 porção", "2 porções" (amountLabel in the app, without the portion's count). */
export function amountText(amount: number, unit?: 'portion'): string {
  if (unit !== 'portion') return `${number(amount, 0)} g`
  return `${number(amount)} ${amount < 2 ? 'porção' : 'porções'}`
}

/** The food's values, per 100 g or per portion. */
function valuesText(food: CatalogFood): string {
  const { kcal, protein, carbs, fat } = food.per100
  const per = food.unit === 'portion' ? 'por porção' : 'em 100 g'
  return `${number(kcal, 0)} kcal ${per} (P ${number(protein)}, C ${number(carbs)}, G ${number(fat)})`
}

/** One line for a food: its name, its id for registrar_refeicao, its values, portions and last amount. */
export function foodLine(food: CatalogFood, pref: FoodPrefData | undefined): string {
  const parts = [`- ${food.name}${pref?.favorite ? ' ★' : ''}: alimento=${food.id}. ${valuesText(food)}`]
  if (food.unit !== 'portion' && food.portions.length > 0) {
    parts.push(`Porções: ${food.portions.map((p) => `${p.label} ${number(p.grams, 0)} g`).join(', ')}`)
  }
  if (finite(pref?.lastGrams)) parts.push(`Última vez: ${amountText(pref.lastGrams as number, food.unit)}`)
  return parts.join('. ')
}

/** One line for a saved meal: its name, its id, what's in it and its total. */
export function mealLine(meal: SavedMeal): string {
  const kcal = meal.items.reduce((sum, item) => sum + item.nutrients.kcal, 0)
  const items = meal.items.map((item) => `${item.name} ${amountText(item.grams, item.unit)}`).join(', ')
  return `- ${meal.name}: refeicao_salva=${meal.id}. ${number(kcal, 0)} kcal: ${items}`
}
