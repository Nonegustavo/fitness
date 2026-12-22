// Supabase Edge Function: the door of the watch app (relogio/ in this repository). The calls and their
// rules are in relogio.ts, the database in supabase.ts.
import { handle } from './relogio.ts'
import { recordsBackend, secretKey } from './supabase.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const key = secretKey((name) => Deno.env.get(name))
const userId = Deno.env.get('RELOGIO_USUARIO') ?? ''
const keyHash = Deno.env.get('RELOGIO_CHAVE_SHA256') ?? ''

Deno.serve((req) =>
  key && userId && keyHash
    ? handle(req, { keyHash }, recordsBackend(url, key, userId))
    : Response.json({ erro: 'Faltam segredos da função (RELOGIO_USUARIO, RELOGIO_CHAVE_SHA256).' }, { status: 500 }),
)
