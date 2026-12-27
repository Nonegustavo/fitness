// Supabase Edge Function: the day for the Kindle's panel (the painel-kindle project), and what is marked on
// it. The call is in painel.ts, the marks' rules in marks.ts, the writes in supabase.ts.
import { dayReader, secretKey } from '../phonebox/supabase.ts'
import { handle } from './painel.ts'
import { markStore } from './supabase.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const key = secretKey((name) => Deno.env.get(name))
// The same user as the other panel's.
const userId = Deno.env.get('PHONEBOX_USUARIO')?.trim() ?? ''
const keyHash = Deno.env.get('PAINEL_CHAVE_SHA256') ?? ''

Deno.serve((req) =>
  key && userId && keyHash
    ? handle(req, { keyHash }, dayReader(url, key, userId), markStore(url, key, userId))
    : Response.json({ erro: 'Faltam segredos da função (PHONEBOX_USUARIO, PAINEL_CHAVE_SHA256).' }, { status: 500 }),
)
