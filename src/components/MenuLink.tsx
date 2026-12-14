import { ChevronRight, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { IconTile, type Tone } from './tone'

/** A line of a menu that opens a screen: its icon, its name and what's there (Mais, Ajustes). */
export function MenuLink({ to, label, detail, icon, tone }: { to: string; label: string; detail: ReactNode; icon: LucideIcon; tone: Tone }) {
  return (
    <Link to={to} className="flex items-center gap-3 py-3 hover:text-accent-ink">
      <IconTile icon={icon} tone={tone} size="md" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        <span className="block truncate text-xs text-muted">{detail}</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-muted" />
    </Link>
  )
}
