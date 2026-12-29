import { Gauge, History, RefreshCw } from 'lucide-react'
import { Link } from 'react-router'
import { Button, Card, cx, Disclosure, Skeleton } from '../../components/ui'
import { useToday } from '../../db/hooks'
import { dayKey, formatDay, formatTime, relativeDay } from '../../lib/dates'
import { useSyncState } from '../../sync/controller'
import { fillPastEfforts, importOlder, syncGarmin, useGarminState, usePastEfforts } from './sync'

/** Settings: the Garmin sync's status, buttons and how to set it up. */
export function GarminCard() {
  const sync = useSyncState()
  const garmin = useGarminState()
  const today = useToday()
  const pastEfforts = usePastEfforts() ?? 0
  if (!sync.configured) return null
  const busy = garmin.phase === 'syncing'
  const when = (at: number) => `${relativeDay(dayKey(at), today)}, ${formatTime(at)}`
  // The key isn't saved yet: a step still to do, not something that broke.
  const notSetUp = garmin.lastError?.missing === 'key'

  return (
    <Card title="Garmin">
      {!sync.authChecked ? (
        <Skeleton className="h-4 w-2/3" />
      ) : !sync.email ? (
        <p className="text-sm text-ink-2">
          Entre na sua{' '}
          <Link to="/ajustes?secao=sincronizacao" className="font-medium text-accent-ink underline underline-offset-2">
            conta
          </Link>{' '}
          para buscar atividades, sono e recuperação do Garmin.
        </p>
      ) : (
        <>
          <p className="text-sm">
            {busy
              ? (garmin.progress ?? 'Buscando…')
              : notSetUp
                ? 'O Garmin ainda não está ligado: a chave não foi salva no Supabase.'
                : garmin.lastOkAt
                  ? `Última busca com sucesso: ${when(garmin.lastOkAt)}`
                  : 'Nenhuma busca ainda.'}
          </p>
          {!busy &&
            (garmin.lastError && !notSetUp ? (
              // Kept across restarts, until a fetch works.
              <p className="mt-1 text-sm text-critical">
                A busca de {when(garmin.lastError.at)} falhou: {garmin.lastError.message}
              </p>
            ) : (
              garmin.message &&
              !notSetUp && (
                <p className={cx('mt-1 text-sm', garmin.phase === 'error' ? 'text-critical' : 'text-ink-2')}>{garmin.message}</p>
              )
            ))}
          {garmin.historyFrom && (
            <p className="mt-1 text-xs text-muted">Dados desde {formatDay(garmin.historyFrom, "d 'de' MMMM 'de' yyyy")}</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void syncGarmin()}>
              <RefreshCw size={16} /> Buscar agora
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void importOlder(90)}>
              <History size={16} /> Buscar 3 meses anteriores
            </Button>
            {pastEfforts > 0 && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void fillPastEfforts()}>
                <Gauge size={16} /> Buscar o esforço das corridas
              </Button>
            )}
          </div>
          {pastEfforts > 0 && (
            <p className="mt-2 text-xs text-muted">
              {pastEfforts === 1 ? '1 corrida está' : `${pastEfforts} corridas estão`} sem esforço. O app lê de novo o arquivo de cada uma e só
              preenche a intensidade que você marcou no relógio.
            </p>
          )}
          <p className="mt-2 text-xs text-muted">O app também busca sozinho, a cada 3 horas, enquanto está aberto.</p>
        </>
      )}
      <Disclosure summary="Como ligar" open={notSetUp} className="mt-3">
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-ink-2">
          <li>
            No site do Garmin Connect, abra{' '}
            <a
              href="https://connect.garmin.com/app/settings/personalApiToken"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-accent-ink underline underline-offset-2"
            >
              Personal API Token
            </a>
            , toque em <strong>Create Key</strong>, aceite os termos e escolha a validade de 1 ano.
          </li>
          <li>
            No Supabase, em <strong>Edge Functions → Secrets</strong>, salve a chave com o nome <code>GARMIN_API_KEY</code>.
            Ela é só sua: não cole em nenhum outro lugar.
          </li>
          <li>
            Opcional, para ver os treinos agendados (do SisRUN, por exemplo): no Garmin Connect, publique o calendário e
            salve o link do mesmo jeito, com o nome <code>GARMIN_CALENDAR_URL</code>.
          </li>
        </ol>
      </Disclosure>
    </Card>
  )
}
