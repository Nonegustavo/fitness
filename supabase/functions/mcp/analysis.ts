// The day's analysis that Claude writes in a conversation (the user's morning routine, say), saved in
// the app through registrar_analise: one record a day in the 'claudeAnalyses' collection (ClaudeAnalysis
// in src/db/types.ts), with the day as its id. Saving the day again replaces it, as the app's push would
// (push_records): the database lets another app change these records and no others
// (supabase/migrations/20261213000000_oauth_save_analysis.sql). Pure, so the tests run it in Node.
import { dayIn, dayText, isDayKey, shiftDay } from './dates.ts'

export const ANALYSIS_COLLECTION = 'claudeAnalyses'

/** How far back an analysis may be saved, as for the meals: the last weeks, not an old diary. */
export const MAX_ANALYSIS_DAYS_BACK = 30
/** A long analysis is a few thousand characters; this keeps a mistake from filling the screen. */
export const MAX_ANALYSIS_CHARS = 12_000

/**
 * A record to save over the one with its id: the server's row (RemoteRecord in src/sync/engine.ts)
 * without its timestamp. The day's analysis, a workout's time (schedule.ts), a gym template or
 * plan (workouts.ts), a food's last amount (foods.ts) or what the user said of a workout (comments.ts).
 */
export interface SavedRecord {
  collection:
    | typeof ANALYSIS_COLLECTION
    | 'eventTimes'
    | 'workoutPlans'
    | 'workoutTemplates'
    | 'exercises'
    | 'taskAgenda'
    | 'foodPrefs'
    | 'activities'
    | 'workoutSessions'
  id: string
  data: Record<string, unknown>
}

export interface AnalysisEntry {
  date: string
  text: string
}

/** The arguments of registrar_analise as an entry, or what is wrong with them. */
export function parseAnalysis(args: unknown, now: Date): AnalysisEntry | string {
  const input = (args ?? {}) as Record<string, unknown>
  const today = dayIn(now)
  const date = input.data ?? today
  if (typeof date !== 'string' || !isDayKey(date)) return 'A data vai no formato AAAA-MM-DD, como 2026-12-08.'
  if (date > today) return `${dayText(date)} ainda não chegou: hoje é ${dayText(today)} no horário de Brasília.`
  if (date < shiftDay(today, -MAX_ANALYSIS_DAYS_BACK)) {
    return `Só dá para salvar análises dos últimos ${MAX_ANALYSIS_DAYS_BACK} dias.`
  }
  if (typeof input.texto !== 'string') return 'Mande a análise em "texto".'
  // Windows line breaks and the blank lines around it out; the rest as written.
  const text = input.texto.replace(/\r\n?/g, '\n').trim()
  if (!text) return 'A análise veio vazia: mande o texto em "texto".'
  if (text.length > MAX_ANALYSIS_CHARS) {
    return `A análise tem ${text.length} caracteres: o máximo é ${MAX_ANALYSIS_CHARS}. Encurte e mande de novo.`
  }
  return { date, text }
}

export function analysisRecord(entry: AnalysisEntry, now: Date): SavedRecord {
  return { collection: ANALYSIS_COLLECTION, id: entry.date, data: { text: entry.text, createdAt: now.getTime() } }
}

export function analysisMessage(entry: AnalysisEntry, now: Date, replaced: boolean): string {
  const today = dayIn(now)
  const day =
    entry.date === today ? `de hoje (${dayText(entry.date)})` : entry.date === shiftDay(today, -1) ? `de ontem (${dayText(entry.date)})` : `de ${dayText(entry.date)}`
  return [
    `Análise ${day} salva no app${replaced ? ', no lugar da que já estava salva nesse dia' : ''}.`,
    'Aparece em Análise do dia na próxima sincronização (com o app aberto, em até 1 minuto). Para apagar, é no app.',
  ].join('\n')
}
