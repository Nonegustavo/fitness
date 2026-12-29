import type { OAuthAuthorizationDetails, OAuthGrant, SupabaseClient } from '@supabase/supabase-js'
import { Check, ClipboardCopy, LoaderCircle, TriangleAlert, Unplug } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { Confirm } from '../../components/Modal'
import { useToast } from '../../components/Toast'
import { Button, Card, Page, Pending, SkeletonLines } from '../../components/ui'
import { dayKey, formatDay } from '../../lib/dates'
import { useSyncState } from '../../sync/controller'
import { describeSyncError, type SyncProblem } from '../../sync/errors'
import { supabase } from '../../sync/supabase'
import { LoginForm } from '../settings/cards/SyncCard'
import { connectorAddress, consentProblem, isClaude, redirectHost } from './connector'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL

/**
 * The Claude connector. Supabase Auth opens it with `?authorization_id=…` when Claude asks for access
 * (Permitir / Recusar); opened from Análise do dia, it shows how to connect and who has access.
 */
export default function ConnectorPage() {
  const [params] = useSearchParams()
  const request = params.get('authorization_id')
  const sync = useSyncState()

  let body: ReactNode
  if (request && window.self !== window.top) {
    // Inside another site's frame, a click on Permitir could be a trick (GitHub Pages can't forbid frames).
    body = (
      <Card title="Pedido de acesso">
        <p className="text-sm text-critical">
          Por segurança, esta tela não responde dentro de outro site. Abra o endereço direto no navegador.
        </p>
      </Card>
    )
  } else if (!supabase) {
    body = (
      <Card>
        <p className="text-sm text-ink-2">
          O conector precisa da sincronização com o Supabase, que ainda não está configurada neste app. O passo a passo
          está no README do projeto.
        </p>
      </Card>
    )
  } else if (!sync.authChecked) {
    body = (
      <Card>
        <Pending />
        <SkeletonLines lines={2} />
      </Card>
    )
  } else if (!sync.email) {
    body = (
      <Card title={request ? 'Pedido de acesso' : 'Apps conectados'}>
        <LoginForm
          key={sync.accountEmail ?? ''}
          initialEmail={sync.accountEmail ?? ''}
          again={sync.expired}
          intro={request ? 'Entre com a sua conta do NoneFit para responder ao pedido.' : 'Entre com a sua conta para ver quem tem acesso.'}
        />
      </Card>
    )
  } else if (request) {
    body = <Consent key={request} id={request} client={supabase} />
  } else {
    body = <Access client={supabase} />
  }

  return (
    <Page
      title="Conector do Claude"
      tone="analysis"
      back={request ? undefined : { to: '/analise', label: 'Análise do dia' }}
    >
      {body}
      {!request && SUPABASE_URL && <HowTo address={connectorAddress(SUPABASE_URL)} />}
    </Page>
  )
}

type Ask =
  | { step: 'loading' }
  | { step: 'ask'; details: OAuthAuthorizationDetails }
  | { step: 'leaving'; to: string; approved: boolean }
  | { step: 'failed'; problem: SyncProblem }

/** The answer to one request. Supabase Auth only takes it from the site's own address (its Site URL). */
function Consent({ id, client }: { id: string; client: SupabaseClient }) {
  const [ask, setAsk] = useState<Ask>({ step: 'loading' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    client.auth.oauth.getAuthorizationDetails(id).then(
      ({ data, error }) => {
        if (!live) return
        if (error || !data) setAsk({ step: 'failed', problem: consentProblem(error) })
        else if ('authorization_id' in data) setAsk({ step: 'ask', details: data })
        else {
          // Allowed before: Supabase answers at once, and the page goes straight back.
          setAsk({ step: 'leaving', to: data.redirect_url, approved: true })
          location.replace(data.redirect_url)
        }
      },
      (error: unknown) => {
        if (live) setAsk({ step: 'failed', problem: consentProblem(error) })
      },
    )
    return () => {
      live = false
    }
  }, [client, id])

  async function answer(approve: boolean) {
    setBusy(true)
    try {
      const options = { skipBrowserRedirect: true }
      const { data, error } = approve
        ? await client.auth.oauth.approveAuthorization(id, options)
        : await client.auth.oauth.denyAuthorization(id, options)
      if (error || !data) throw error ?? new Error('O Supabase não respondeu.')
      setAsk({ step: 'leaving', to: data.redirect_url, approved: approve })
      // Replaced, so going back doesn't land on a request already answered.
      location.replace(data.redirect_url)
    } catch (error) {
      setAsk({ step: 'failed', problem: consentProblem(error) })
    } finally {
      setBusy(false)
    }
  }

  if (ask.step === 'loading') {
    return (
      <Card>
        <Pending />
        <SkeletonLines lines={3} />
      </Card>
    )
  }
  if (ask.step === 'failed') {
    return (
      <Card title="Não deu para responder">
        <p className="text-sm text-critical">{ask.problem.message}</p>
        {ask.problem.detail && <p className="mt-1 text-xs break-words text-muted">{ask.problem.detail}</p>}
      </Card>
    )
  }
  if (ask.step === 'leaving') {
    return (
      <Card>
        <p className="flex items-center gap-2 text-sm">
          <LoaderCircle size={16} className="shrink-0 animate-spin" />
          {ask.approved ? 'Acesso permitido.' : 'Pedido recusado.'} Voltando para {redirectHost(ask.to)}…
        </p>
      </Card>
    )
  }

  const { details } = ask
  const name = details.client.name.trim() || 'Um app'
  return (
    <Card title="Pedido de acesso">
      <p className="text-sm">
        <strong>{name}</strong> quer acessar o NoneFit, o NoneCash e o NoneTask da conta <strong className="break-words">{details.user.email}</strong>.
      </p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-2">
        <li>
          Ele lê os seus dados quando você pede numa conversa: o resumo do dia, o mesmo do “Copiar resumo”, e os registros
          (refeições, treinos, corridas, sono, peso, medidas, hábitos, diário e metas).
        </li>
        <li>
          Quando você pede, registra refeições e água, salva a análise do dia, marca treinos, edita fichas e exercícios e
          escreve o comentário, o esforço e o desconforto de um treino feito. Mostra antes o que vai trocar nas fichas, nos
          exercícios e nos comentários.
        </li>
        <li>Não vê as fotos e não usa o Garmin, o SisRUN nem a IA do app.</li>
        <li>Dá para desconectar quando quiser: em Análise do dia → Conector do Claude, ou nos conectores do Claude.</li>
      </ul>
      {!isClaude(details.redirect_uri) && (
        <p className="mt-3 flex gap-1.5 text-sm text-critical">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" />
          <span>
            A resposta não vai para o Claude, e sim para <strong className="break-words">{redirectHost(details.redirect_uri)}</strong>.
            Só permita se foi você quem pediu.
          </span>
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <Button className="flex-1" disabled={busy} onClick={() => void answer(false)}>
          Recusar
        </Button>
        <Button variant="primary" className="flex-1" disabled={busy} onClick={() => void answer(true)}>
          <Check size={16} /> Permitir
        </Button>
      </div>
    </Card>
  )
}

/** Who was allowed in, and a way to take it back. */
function Access({ client }: { client: SupabaseClient }) {
  const toast = useToast()
  const [grants, setGrants] = useState<OAuthGrant[] | SyncProblem>()
  const [reads, setReads] = useState(0)
  const [leaving, setLeaving] = useState<OAuthGrant | null>(null)

  useEffect(() => {
    let live = true
    const failed = (error: unknown) => describeSyncError(error ?? '', 'Não deu para ler quem tem acesso.')
    client.auth.oauth.listGrants().then(
      ({ data, error }) => {
        if (live) setGrants(error || !data ? failed(error) : data)
      },
      (error: unknown) => {
        if (live) setGrants(failed(error))
      },
    )
    return () => {
      live = false
    }
  }, [client, reads])

  async function revoke(grant: OAuthGrant) {
    const { error } = await client.auth.oauth.revokeGrant({ clientId: grant.client.id })
    toast({ message: error ? describeSyncError(error, 'Não deu para desconectar.').message : `${grant.client.name || 'App'} desconectado` })
    setReads((n) => n + 1)
  }

  return (
    <Card title="Apps conectados">
      {grants === undefined ? (
        <>
          <Pending />
          <SkeletonLines lines={2} />
        </>
      ) : !Array.isArray(grants) ? (
        <>
          <p className="text-sm text-critical">{grants.message}</p>
          {grants.detail && <p className="mt-1 text-xs break-words text-muted">{grants.detail}</p>}
        </>
      ) : grants.length === 0 ? (
        <p className="text-sm text-ink-2">Nenhum app tem acesso.</p>
      ) : (
        <ul className="divide-y divide-line">
          {grants.map((grant) => (
            <li key={grant.client.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{grant.client.name || 'Sem nome'}</span>
                <span className="block text-xs text-muted">
                  Desde {formatDay(dayKey(new Date(grant.granted_at)), "d 'de' MMMM 'de' yyyy")}
                </span>
              </span>
              <Button size="sm" variant="ghost" onClick={() => setLeaving(grant)}>
                <Unplug size={16} /> Desconectar
              </Button>
            </li>
          ))}
        </ul>
      )}
      {leaving && (
        <Confirm
          title={`Desconectar ${leaving.client.name || 'este app'}?`}
          message="Ele para de ler os seus dados, de registrar refeições e água e de salvar a análise do dia. Para voltar, conecte de novo no Claude."
          confirmLabel="Desconectar"
          danger
          onConfirm={() => void revoke(leaving)}
          onClose={() => setLeaving(null)}
        />
      )}
    </Card>
  )
}

function HowTo({ address }: { address: string }) {
  const toast = useToast()

  async function copy() {
    try {
      await navigator.clipboard.writeText(address)
      toast({ message: 'Endereço copiado' })
    } catch {
      toast({ message: 'Não deu para copiar: selecione o endereço' })
    }
  }

  return (
    <Card title="Como conectar">
      <p className="text-sm text-ink-2">
        Com o conector, o Claude lê sozinho o resumo do dia e os seus registros de qualquer período, sem copiar e colar, e
        registra as refeições e a água que você contar: no claude.ai e nos apps do computador e do celular.
      </p>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink-2">
        <li>
          No claude.ai, abra{' '}
          <a
            href="https://claude.ai/customize/connectors"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-accent-ink underline underline-offset-2"
          >
            Customize → Connectors
          </a>
          , toque em <strong>+ Add → Add custom connector</strong> e cole este endereço:
          <span className="mt-1.5 flex items-center gap-2">
            <code className="min-w-0 flex-1 rounded-lg bg-surface-2 px-2 py-1.5 text-xs break-all text-ink select-all">{address}</code>
            <Button size="sm" onClick={() => void copy()}>
              <ClipboardCopy size={16} /> Copiar
            </Button>
          </span>
          <span className="mt-1.5 block">
            No login, deixe OAuth com o registro automático (DCR) e toque em <strong>Add</strong>.
          </span>
        </li>
        <li>
          Toque em <strong>Connect</strong>. O Claude abre esta tela no site do app: entre, se pedir, e permita o acesso.
        </li>
        <li>
          Numa conversa, peça a análise do dia: o Claude busca o resumo sozinho. Pergunte também de outros dias e períodos
          (“quanto eu pesava em março?”), e ele lê os registros. Para registrar, conte o que comeu ou bebeu, ou como
          foi o treino, e peça para ele registrar.
        </li>
      </ol>
      <p className="mt-3 text-xs text-muted">
        O app salva o resumo sozinho quando está aberto, com a sincronização ligada; o Claude lê o último salvo e diz de
        quando ele é. Ele lê os registros já sincronizados, e o que ele registra aparece no app na sincronização seguinte.
      </p>
    </Card>
  )
}
