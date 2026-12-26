// Supabase Edge Function: the day's summary for the desk panel (phonebox/ in this repository). The summary
// and its rules are in phonebox.ts, the reads in supabase.ts.
import { handle } from './phonebox.ts'
import { dayReader, secretKey } from './supabase.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const key = secretKey((name) => Deno.env.get(name))
const userId = Deno.env.get('PHONEBOX_USUARIO')?.trim() ?? ''
const keyHash = Deno.env.get('PHONEBOX_CHAVE_SHA256') ?? ''

Deno.serve((req) =>
  key && userId && keyHash
    ? handle(req, { keyHash }, dayReader(url, key, userId))
    : Response.json({ erro: 'Faltam segredos da função (PHONEBOX_USUARIO, PHONEBOX_CHAVE_SHA256).' }, { status: 500 }),
)
