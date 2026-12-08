// Supabase Edge Function: the Fitness connector for Claude (a remote MCP server). Claude signs in with
// the project's own OAuth 2.1 server (Supabase Auth), with the user's approval on the app's connector
// screen (Análise do dia → Conector do Claude), and reads the summary the app saves and the records.
// Every call goes out with the user's token, so the database's rules apply; the function holds no key
// of its own.
// The protocol is in mcp.ts, the Supabase calls in supabase.ts.
import { configFor, handle } from './mcp.ts'
import { publishableKey, supabaseBackend } from './supabase.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const apikey = publishableKey((name) => Deno.env.get(name))
const config = configFor(url)
const backend = apikey ? supabaseBackend(url, apikey) : undefined

Deno.serve((req) =>
  backend
    ? handle(req, config, backend)
    : Response.json({ error: 'Falta a chave pública do projeto (SUPABASE_PUBLISHABLE_KEYS) no ambiente da função.' }, { status: 500 }),
)
