import { Settings, SlidersHorizontal } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router'
import { Carousel } from '../../components/Carousel'
import { PullToRefresh } from '../../components/PullToRefresh'
import { useToast } from '../../components/Toast'
import { Button, Columns, Page, Pending, Stack } from '../../components/ui'
import { useNow, useSettings, useSettingsRead, useToday } from '../../db/hooks'
import { formatDay } from '../../lib/dates'
import { WeekCard } from '../calendar/cards'
import { RecapBanner } from '../recap/RecapBanner'
import { refreshAll } from '../status/refresh'
import { StatusDot } from '../status/StatusDot'
import { ELEMENT_VIEWS } from './elements'
import { elementInfo, homeAreas, orderForTime } from './homeCards'
import { NowCard } from './NowCard'
import { QuickGrid } from './tiles'

// The editor drags and drops: that code only loads when it opens, not with the first screen.
const CustomizeHome = lazy(() => import('./CustomizeHome').then((module) => ({ default: module.CustomizeHome })))

/**
 * The Hoje screen, like Garmin Connect's: "Em foco", big cards side by side to swipe through, and
 * "Visualização rápida", small cards two per row. Which elements go in each is up to the user. On a wide
 * window the two stand side by side, the day at the left and the small cards at the right; the phone
 * shows them one after the other, in this order.
 */
export default function TodayPage() {
  const today = useToday()
  const settings = useSettings()
  // The areas the user saved, not the default ones meanwhile: the screen waits for them.
  const settingsRead = useSettingsRead()
  const [customizing, setCustomizing] = useState(false)
  const toast = useToast()
  const areas = homeAreas(settings)
  // Checked every 10 minutes: enough for the order of "Em foco" to follow the time of day.
  const hour = useNow(600_000).getHours()
  const focus = areas.smartOrder ? orderForTime(areas.focus, hour) : areas.focus

  // Pulling the page down brings what's new from the server and from Garmin right away, and says how it went.
  const refresh = async () => toast({ message: await refreshAll() })

  const day = (
    <>
      {areas.now && <NowCard today={today} />}
      {areas.week && <WeekCard today={today} />}
      {focus.length > 0 && (
        <div>
          <h2 className="mb-2 text-base font-semibold">Em foco</h2>
          <Carousel
            label="Em foco"
            tabs={focus.map((id) => {
              const element = elementInfo(id)!
              return { icon: element.icon, tone: element.tone, label: element.label }
            })}
          >
            {focus.map((id) => {
              const Big = ELEMENT_VIEWS[id]?.big
              return Big && <Big key={id} today={today} />
            })}
          </Carousel>
        </div>
      )}
    </>
  )
  const quick = areas.quick.length > 0 && (
    <QuickGrid>
      {areas.quick.map((id) => {
        const Small = ELEMENT_VIEWS[id]?.small
        return Small && <Small key={id} today={today} />
      })}
    </QuickGrid>
  )
  // Two columns only with something for each: a side left empty would be half a window of nothing.
  const sides = (areas.week || focus.length > 0) && areas.quick.length > 0

  return (
    <PullToRefresh onRefresh={refresh}>
    <Page
      title="Hoje"
      tone="today"
      wide={sides}
      subtitle={formatDay(today)}
      actions={
        <>
          {/* The way into the panel's editor, in sight as in the family's screens; on the phone, its icon alone. */}
          <Button size="sm" className="relative max-sm:w-10 max-sm:px-0" title="Personalizar painel" onClick={() => setCustomizing(true)}>
            <SlidersHorizontal size={16} aria-hidden />
            <span className="max-sm:sr-only">Personalizar painel</span>
          </Button>
          <Link
            to="/ajustes"
            aria-label="Ajustes"
            title="Ajustes"
            className="relative inline-flex size-10 items-center justify-center rounded-[10px] text-ink-2 hover:bg-surface-2 hover:text-ink lg:hidden"
          >
            <Settings size={20} />
            {/* A source of data that needs a look (the sync, Garmin…) shows here; Ajustes says which. */}
            <StatusDot className="top-1.5 right-1.5" />
          </Link>
        </>
      }
    >
      {!settingsRead && <Pending />}
      <RecapBanner today={today} />
      {sides ? (
        <Columns>
          <Stack>{day}</Stack>
          <Stack>{quick}</Stack>
        </Columns>
      ) : (
        <>
          {day}
          {quick}
        </>
      )}

      <div className="flex justify-center">
        <Button size="sm" variant="ghost" onClick={() => setCustomizing(true)}>
          <SlidersHorizontal size={16} /> Personalizar painel
        </Button>
      </div>

      {customizing && (
        <Suspense fallback={null}>
          <CustomizeHome onClose={() => setCustomizing(false)} />
        </Suspense>
      )}
    </Page>
    </PullToRefresh>
  )
}
