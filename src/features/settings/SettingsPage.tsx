import { Settings } from 'lucide-react'
import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { MenuLink } from '../../components/MenuLink'
import { Card, cx, Page } from '../../components/ui'
import { AppUpdateCard } from '../../ota/AppUpdateCard'
import { refreshEdgePanel } from '../../panel/native'
import { isAndroidApp } from '../healthconnect/plugin'
import { useSettingsGroups, type SettingsGroup } from './groups'

/**
 * Ajustes: a list of groups, each opening its cards. A link can go straight to a group or to one of its
 * cards: /ajustes?secao=fontes, ?secao=garmin, ?secao=sobre-mim…
 */
export default function SettingsPage() {
  const [params] = useSearchParams()
  const section = params.get('secao')
  const blocks = useSettingsGroups()
  const group = blocks.flat().find(({ id, cards }) => id === section || cards.some((card) => card.id === section))
  const open = group?.id
  // A card further down its group; the first one is already in sight.
  const below = group && section && group.cards.findIndex((card) => card.id === section) > 0 ? section : undefined

  useEffect(() => {
    void refreshEdgePanel()
  }, [])

  // The groups share the list's address (the layout only starts at the top when that changes).
  useEffect(() => {
    if (below) document.querySelector(`[data-secao="${CSS.escape(below)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else window.scrollTo(0, 0)
  }, [open, below])

  return group ? <GroupPage key={group.id} group={group} /> : <List key="lista" blocks={blocks} />
}

function List({ blocks }: { blocks: SettingsGroup[][] }) {
  return (
    <Page title="Ajustes" icon={Settings} tone="settings">
      {blocks.map((block) => (
        <Card key={block[0].id} className="py-1">
          <ul className="divide-y divide-line">
            {block.map(({ id, title, icon, tone, summary, alert }) => (
              <li key={id}>
                <MenuLink
                  to={`/ajustes?secao=${id}`}
                  label={title}
                  icon={icon}
                  tone={tone}
                  detail={
                    <span className={cx(alert === 'error' && 'text-critical', alert === 'warn' && 'text-(--tone-habits)')}>{summary}</span>
                  }
                />
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {/* On the website the version is only a line. */}
      {!isAndroidApp() && <AppUpdateCard />}
    </Page>
  )
}

function GroupPage({ group: { title, icon, tone, cards } }: { group: SettingsGroup }) {
  return (
    <Page title={title} icon={icon} tone={tone} back={{ to: '/ajustes', label: 'Ajustes' }}>
      {cards.map(({ id, card }) => (
        // A card with nothing to show on this device takes no room.
        <div key={id} data-secao={id} className="scroll-mt-4 empty:hidden">
          {card}
        </div>
      ))}
    </Page>
  )
}
