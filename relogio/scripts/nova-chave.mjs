// Gera a chave do relógio: grava source/Chave.mc (fora do git) e mostra o SHA-256, que vai para o
// segredo RELOGIO_CHAVE_SHA256 da função relogio no Supabase. A chave em si não sai deste computador
// e do relógio. Rodar de novo troca a chave (a antiga para de funcionar quando o segredo mudar).
//
//   node scripts/nova-chave.mjs
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const arquivo = join(dirname(fileURLToPath(import.meta.url)), '..', 'source', 'Chave.mc')
if (existsSync(arquivo) && !process.argv.includes('--trocar')) {
  console.error('source/Chave.mc já existe. Para gerar outra chave: node scripts/nova-chave.mjs --trocar')
  process.exit(1)
}
const chave = randomBytes(32).toString('base64url')
writeFileSync(arquivo, `// Gerado por scripts/nova-chave.mjs. Não vai para o git.\nmodule Chave {\n    const VALOR = "${chave}";\n}\n`)
console.log('Chave gravada em source/Chave.mc.')
console.log('SHA-256 para o segredo RELOGIO_CHAVE_SHA256:')
console.log(createHash('sha256').update(chave).digest('hex'))
