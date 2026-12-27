// Supabase Edge Function: the day for the Kindle's panel (the painel-kindle project), and what is marked on
// it. The call is in painel.ts, the rules in marks.ts, now.ts and month.ts, the database in supabase.ts.
import { dayReader, secretKey } from '../phonebox/supabase.ts'
import { handle } from './painel.ts'
import { markStore, moreReader } from './supabase.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const key = secretKey((name) => Deno.env.get(name))
// The same user as the other panel's.
const userId = Deno.env.get('PHONEBOX_USUARIO')?.trim() ?? ''
const keyHash = Deno.env.get('PAINEL_CHAVE_SHA256') ?? ''

Deno.serve((req) =>
  key && userId && keyHash
    ? handle(req, { keyHash }, dayReader(url, key, userId), markStore(url, key, userId), moreReader(url, key, userId))
    : Response.json({ erro: 'Faltam segredos da função (PHONEBOX_USUARIO, PAINEL_CHAVE_SHA256).' }, { status: 500 }),
)
