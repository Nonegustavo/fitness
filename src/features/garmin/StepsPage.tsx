import { useMemo } from 'react'
import { Link } from 'react-router'
import { PeriodBars } from '../../components/PeriodBars'
import { PeriodControl, useFirstDay, usePeriod } from '../../components/PeriodControl'
import { Card, Columns, Empty, Page, SkeletonCard, SkeletonLines, Split, Stack, Stat } from '../../components/ui'
import { useToday } from '../../db/hooks'
import { db } from '../../db/schema'
import type { DailyHealth } from '../../db/types'
import { dayRange, formatDay, relativeDay, shiftDay, type DayKey } from '../../lib/dates'
import { formatNumber } from '../../lib/format'
import { useDailyHealth } from './recovery'

const DAYS = 30

const hasSteps = (day: DailyHealth) => day.steps !== undefined
const formatSteps = (value: number) => `${formatNumber(value, 0)} passos`
const stepsAxis = (value: number) => (value >= 1000 ? `${formatNumber(value / 1000, 0)} mil` : String(value))

const average = (values: number[]) => (values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : undefined)

/** Steps day by day from the watch (and the calories of each day), as the Garmin sync brought them. */
export default function StepsPage() {
  const today = useToday()
  const from = shiftDay(today, -(DAYS - 1))
  const rows = useDailyHealth(from, today)

  if (!rows) {
    return (
      <Page title="Passos" tone="today" wide="full">
        <Columns>
          <Split from="3xl">
            <Stack>
              <SkeletonCard lines={2} />
            </Stack>
            <Stack>
              <SkeletonCard lines={6} />
            </Stack>
          </Split>
          {/* The list's place on a wide screen; the phone shows the two cards above, as before. */}
          <Stack className="max-xl:hidden">
            <SkeletonCard lines={8} />
          </Stack>
        </Columns>
      </Page>
    )
  }

  const byDay = new Map(rows.map((row) => [row.id, row]))
  const days = dayRange(from, today)
  const steps = days.map((day) => byDay.get(day)?.steps)
  const known = (list: (number | undefined)[]) => list.filter((value): value is number => value !== undefined)
  // Today isn't over: the averages leave it out.
  const week = average(known(steps.slice(-8, -1)))
  const month = average(known(steps.slice(0, -1)))
  const best = days.reduce<{ day: string; steps: number } | undefined>((top, day, i) => {
    const value = steps[i]
    return value !== undefined && (!top || value > top.steps) ? { day, steps: value } : top
  }, undefined)
  const listed = [...rows].filter((row) => row.steps !== undefined || row.calories?.total !== undefined).reverse()

  return (
    <Page
      title="Passos"
      tone="today"
      subtitle="Do relógio, até a última sincronização do Garmin"
      wide={listed.length > 0 && 'full'}
    >
      {listed.length === 0 ? (
        <Card>
          <Empty>Nenhum dia com passos ainda.</Empty>
          <p className="text-sm text-ink-2">
            Eles chegam com a sincronização do Garmin.{' '}
            <Link to="/ajustes?secao=garmin" className="font-medium text-accent-ink underline underline-offset-2">
              Ligar em Ajustes
            </Link>
          </p>
        </Card>
      ) : (
        <Columns>
          {/* The numbers and the history: one under the other, and side by side on a very wide window. */}
          <Split from="3xl">
            <Stack>
              <Card>
                {/* Four across when the card itself is wide enough, not the window: on a computer it is one of two columns. */}
                <div className="@container">
                  <div className="grid grid-cols-2 gap-4 @md:grid-cols-4">
                    <Stat label="Hoje" value={steps.at(-1) !== undefined ? formatNumber(steps.at(-1)!, 0) : '—'} note="até a sincronização" />
                    <Stat label="Média de 7 dias" value={week !== undefined ? formatNumber(week, 0) : '—'} />
                    <Stat label={`Média de ${DAYS} dias`} value={month !== undefined ? formatNumber(month, 0) : '—'} />
                    <Stat label="Melhor dia" value={best ? formatNumber(best.steps, 0) : '—'} note={best && relativeDay(best.day, today)} />
                  </div>
                </div>
              </Card>
            </Stack>
            <Stack>
              <StepsHistory today={today} />
            </Stack>
          </Split>

          <Stack>
            <Card title="Dia a dia">
              <ul className="divide-y divide-line">
                {listed.map((row) => (
                  <li key={row.id} className="flex items-baseline gap-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 text-ink-2 first-letter:uppercase">
                      {row.id === today ? 'hoje' : formatDay(row.id, "EEE, d 'de' MMM")}
                    </span>
                    <span className="w-14 text-right font-medium tabular-nums">{row.steps !== undefined ? formatNumber(row.steps, 0) : '—'}</span>
                    <span className="w-36 shrink-0 text-right text-xs text-muted tabular-nums">
                      {row.calories?.total !== undefined && `${formatNumber(row.calories.total, 0)} kcal`}
                      {row.calories?.active !== undefined && ` · ${formatNumber(row.calories.active, 0)} ativas`}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </Stack>
        </Columns>
      )}
    </Page>
  )
}

/** Steps over the period picked: each day, or the average per day of a week, month or year. */
function StepsHistory({ today }: { today: DayKey }) {
  const earliest = useFirstDay(db.dailyHealth, 'id', hasSteps)
  const period = usePeriod('passos', { earliest })
  const rows = useDailyHealth(period.window.from, period.window.to)
  const steps = useMemo(
    () => (rows ?? []).flatMap((row) => (row.steps !== undefined ? [{ date: row.id, value: row.steps }] : [])),
    [rows],
  )
  return (
    <Card title="Histórico">
      <PeriodControl period={period} />
      {rows ? (
        <PeriodBars
          periods={period.window}
          values={steps}
          how="perDay"
          unfinished={today}
          format={formatSteps}
          axisFormat={stepsAxis}
          label="Passos por dia"
          step={2000}
        />
      ) : (
        <SkeletonLines lines={5} />
      )}
    </Card>
  )
}
