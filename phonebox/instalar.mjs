// Sets up, or updates, the None apps' page in the PhoneBox on this Windows computer: a folder of its own
// outside the repository (whose branches change), with the bridge and its key; the scheduled task that runs
// the bridge; and the page itself. Run it again after changing widget.html or ponte.mjs.
//        node phonebox/instalar.mjs                  sets up or updates
//        node phonebox/instalar.mjs --trocar-chave   the same, with a new key (the function's secret changes too)
//        node phonebox/instalar.mjs --remover        takes the page, the task and the folder away
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUSH_KEY } from './ponte.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const FOLDER = join(homedir(), '.none-phonebox')
const CONFIG = join(FOLDER, 'config.json')
const BRIDGE = join(FOLDER, 'ponte.mjs')
const PHONEBOX = 'http://127.0.0.1:8765'
const TASK = 'None no PhoneBox'
const EVERY_MIN = 2

/** The page's id in PhoneBox: POST /api/goto/none shows it. */
const PAGE = 'none'

const FONTS = [
  ['Inter', '100 900', '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'],
  ['Barlow Condensed', '600', '@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2'],
]

/** widget.html with the app's fonts inside: PhoneBox keeps a widget as one text, and it can load nothing else. */
export function widgetHtml() {
  const faces = FONTS.map(([family, weight, file]) => {
    const data = readFileSync(join(ROOT, 'node_modules', file)).toString('base64')
    return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${data}) format('woff2')}`
  })
  return readFileSync(new URL('./widget.html', import.meta.url), 'utf8').replace('/* fontes */', () => faces.join('\n'))
}

/**
 * PhoneBox's settings with the page as it is now. A page already there only gets the new HTML: its name, its
 * place among the others and its size stay as the user left them.
 */
export function withPage(settings, html) {
  const pages = settings.pages ?? []
  if (pages.some((page) => page.id === PAGE)) {
    const update = (widget) => (widget.type === 'html' ? { ...widget, options: { ...widget.options, html } } : widget)
    return { ...settings, pages: pages.map((page) => (page.id === PAGE ? { ...page, widgets: page.widgets.map(update) } : page)) }
  }
  const widget = {
    id: 'dia',
    type: 'html',
    x: 0,
    y: 0,
    w: 12,
    h: 6,
    // Held upright, the whole screen too.
    upright: { x: 0, y: 0, w: 6, h: 12 },
    // It fills the page, so a sideways swipe on it has to turn the page.
    options: { html, transparent: true, swipe: true },
  }
  return { ...settings, pages: [...pages, { id: PAGE, title: 'None', icon: '📋', enabled: true, upright: true, widgets: [widget] }] }
}

export const withoutPage = (settings) => ({ ...settings, pages: (settings.pages ?? []).filter((page) => page.id !== PAGE) })

/**
 * Changes PhoneBox's settings: reads them, and writes them back only if nobody changed them meanwhile
 * (X-Config-Version). PhoneBox itself puts back the keys it hides from the reading, and keeps the file it had
 * as config.json.bak.
 */
export async function changeSettings(phonebox, change, request = fetch) {
  const read = await request(`${phonebox}/api/settings`)
  if (!read.ok) throw new Error(`O PhoneBox não mostrou os ajustes (${read.status}).`)
  const save = await request(`${phonebox}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Config-Version': read.headers.get('X-Config-Version') ?? '' },
    body: JSON.stringify(change(await read.json())),
  })
  if (!save.ok) throw new Error(`O PhoneBox não gravou a página (${save.status}): ${(await save.text()).slice(0, 200)}`)
}

/** Runs PowerShell with the values in the environment, so no path has to be quoted into the script. */
const powershell = (script, env = {}) =>
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; ${script}`], {
    env: { ...process.env, NONE_TASK: TASK, ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
  })

/** Right away, and every few minutes while the user is signed in. `conhost --headless` runs it with no window. */
const schedule = () =>
  powershell(
    `$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\conhost.exe" -Argument ('--headless "{0}" "{1}"' -f $env:NONE_NODE, $env:NONE_BRIDGE)
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddSeconds(3) -RepetitionInterval (New-TimeSpan -Minutes ${EVERY_MIN})
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 1)
    Register-ScheduledTask -TaskName $env:NONE_TASK -Description 'Leva o dia dos apps None ao PhoneBox (repositório fitness, pasta phonebox).' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null`,
    { NONE_NODE: process.execPath, NONE_BRIDGE: BRIDGE },
  )

const unschedule = () => powershell('Get-ScheduledTask | Where-Object TaskName -eq $env:NONE_TASK | Unregister-ScheduledTask -Confirm:$false')

/** The bridge's config.json as the last time left it: where the function and PhoneBox are, and the key. */
const saved = () => (existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, 'utf8')) : {})

/** The function in the app's own project. */
function functionUrl() {
  if (existsSync(join(ROOT, '.env.local'))) process.loadEnvFile(join(ROOT, '.env.local'))
  const project = process.env.VITE_SUPABASE_URL
  if (!project) throw new Error('Falta o endereço do projeto no Supabase: VITE_SUPABASE_URL, no .env.local (veja o README).')
  return `${project.replace(/\/+$/, '')}/functions/v1/phonebox`
}

async function install() {
  const { funcao = functionUrl(), phonebox = PHONEBOX, chave: last } = saved()
  const chave = last && !process.argv.includes('--trocar-chave') ? last : randomBytes(32).toString('base64url')
  mkdirSync(FOLDER, { recursive: true })
  writeFileSync(CONFIG, `${JSON.stringify({ funcao, phonebox, chave }, null, 2)}\n`)
  copyFileSync(new URL('./ponte.mjs', import.meta.url), BRIDGE)
  const html = widgetHtml()
  await changeSettings(phonebox, (settings) => withPage(settings, html))
  schedule()
  console.log(`Pronto: a página "None" está no PhoneBox, e a tarefa "${TASK}" roda a cada ${EVERY_MIN} minutos.`)
  console.log('O segredo PHONEBOX_CHAVE_SHA256 da função, no Supabase, tem que ser este:')
  console.log(createHash('sha256').update(chave).digest('hex'))
}

/** What is on this computer goes first: it can go with PhoneBox closed, or already uninstalled. */
async function remove() {
  const { phonebox = PHONEBOX } = saved()
  unschedule()
  rmSync(FOLDER, { recursive: true, force: true })
  console.log('Tirei a tarefa agendada e a pasta da ponte.')
  await changeSettings(phonebox, withoutPage)
  await fetch(`${phonebox}/api/push/${PUSH_KEY}`, { method: 'DELETE' })
  console.log('Tirei a página do PhoneBox. A função continua no Supabase.')
}

if (import.meta.main) {
  try {
    await (process.argv.includes('--remover') ? remove() : install())
  } catch (error) {
    console.error(error.cause?.code === 'ECONNREFUSED' ? 'Não achei o PhoneBox neste computador. Abra o PhoneBox e rode de novo.' : error.message)
    process.exitCode = 1
  }
}
