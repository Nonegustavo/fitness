import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GUIDE, TABLES } from './guide.ts'

// The app's own description of its records, read as text: the function can't import the app's database
// code (Dexie), and the guide must follow it.
const source = (path: string) => readFileSync(new URL(`../../../src/db/${path}`, import.meta.url), 'utf8')
const schema = source('schema.ts')
const types = source('types.ts')

const SYNCED = [...(/export const SYNCED_TABLES = \[([\s\S]*?)\] as const/.exec(schema)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1])
const ROW_TYPE = Object.fromEntries([...schema.matchAll(/^\s+(\w+)!: Table<(\w+), string>/gm)].map((m) => [m[1], m[2]]))

interface Field {
  name: string
  /** The type as written, where the interfaces it holds are named. */
  type: string
  /** The fields of an object written in place (`sleep?: { … }`). */
  inner: Field[]
}

/** Every interface of types.ts with its fields. */
const INTERFACES = new Map<string, Field[]>()
for (const [, name, body] of types.matchAll(/^export interface (\w+)(?: extends [^{]+)? \{\n([\s\S]*?)^\}/gm)) {
  const fields: Field[] = []
  for (const line of body.split('\n')) {
    const field = /^( +)(\w+)\??: (.+)$/.exec(line)
    if (!field) continue
    const [, indent, fieldName, type] = field
    if (indent.length === 2) fields.push({ name: fieldName, type, inner: [] })
    else fields.at(-1)?.inner.push({ name: fieldName, type, inner: [] })
  }
  INTERFACES.set(name, fields)
}

/** The field names a table's guide must explain: its own, and those of the interfaces they hold. */
function names(fields: Field[], ignore: string[], seen = new Set<string>()): string[] {
  return fields.flatMap((field) => {
    if (ignore.includes(field.name)) return [field.name]
    const held = [...field.type.matchAll(/\b([A-Z]\w*)\b/g)].map((m) => m[1]).filter((type) => INTERFACES.has(type) && !seen.has(type))
    return [
      field.name,
      ...names(field.inner, ignore, seen),
      ...held.flatMap((type) => names(INTERFACES.get(type) ?? [], ignore, new Set([...seen, type]))),
    ]
  })
}

describe('the guide to the records', () => {
  it('has every synced table of the app, in its order', () => {
    expect(SYNCED.length).toBeGreaterThan(20)
    expect(TABLES).toEqual(SYNCED)
  })

  it('explains every field the app keeps in each table', () => {
    for (const table of TABLES) {
      const fields = INTERFACES.get(ROW_TYPE[table])
      expect(fields, `${table}: ${ROW_TYPE[table]}`).toBeDefined()
      const { text, ignore = [] } = GUIDE[table]
      const missing = [...new Set(names(fields ?? [], ignore))].filter((name) => !new RegExp(`\\b${name}\\b`).test(text))
      expect(missing, table).toEqual([])
    }
  })

  it('names the ignored fields, which are the app’s own arrangement', () => {
    for (const table of TABLES) {
      for (const name of GUIDE[table].ignore ?? []) expect(GUIDE[table].text, `${table}.${name}`).toMatch(new RegExp(`\\b${name}\\b`))
    }
  })

  it('reads a sample of the parsed types right', () => {
    // A check of the parser itself: nested fields, held interfaces and a type written in place.
    const health = names(INTERFACES.get('DailyHealth') ?? [], [])
    expect(health).toEqual(expect.arrayContaining(['sleep', 'deepSec', 'avgRespiration', 'hrv', 'lastNight', 'sleepStages', 'stage']))
    const session = names(INTERFACES.get('WorkoutSession') ?? [], [])
    expect(session).toEqual(expect.arrayContaining(['exercises', 'sets', 'rir', 'target', 'repsMax']))
  })
})
