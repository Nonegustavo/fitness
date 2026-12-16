import { useId, type ReactNode } from 'react'

/** The apps of the family, each with its clipboard (the same board, a drawing of its own inside). */
export type FamilyApp = 'task' | 'cash' | 'fit'

const NAMES: Record<FamilyApp, string> = { task: 'NoneTask', cash: 'NoneCash', fit: 'NoneFit' }

const SHORT: Record<FamilyApp, string> = { task: 'Task', cash: 'Cash', fit: 'Fit' }

/** The short name, under the icons of the app switcher. */
export const appShortName = (app: FamilyApp): string => SHORT[app]

export const appName = (app: FamilyApp): string => NAMES[app]

/** The color of each app (--app-* in index.css). */
export const appColor = (app: FamilyApp): string => `var(--app-${app})`

/** What is cut out of the board: a grid of dots (tasks), a table (money), bars (workouts). */
function Inside({ app }: { app: FamilyApp }): ReactNode {
  switch (app) {
    case 'task':
      return [9.8, 14, 18.2].flatMap((y) => [7.8, 12, 16.2].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={0.95} />))
    case 'cash':
      return (
        <g fill="none" stroke="#000" strokeWidth={1.05} strokeLinecap="round" strokeLinejoin="round">
          <rect x={7.2} y={8.2} width={9.6} height={11.6} rx={0.5} />
          <path d="M7.2 12.07H16.8M7.2 15.93H16.8M12 8.2V19.8" />
        </g>
      )
    case 'fit':
      return (
        <>
          <rect x={6.9} y={14} width={2.9} height={6.4} rx={0.7} />
          <rect x={10.6} y={10} width={2.9} height={10.4} rx={0.7} />
          <rect x={14.3} y={16.6} width={2.9} height={3.8} rx={0.7} />
        </>
      )
  }
}

/**
 * The app's clipboard in its color, with the drawing cut out (what is behind shows through), as in
 * the family's icons (Folhas 2). Decorative: say what it is next to it, or give a `label`.
 */
export function AppIcon({ app, size = 24, label, className }: { app: FamilyApp; size?: number; label?: string; className?: string }) {
  // useId gives characters (« ») that a url(#…) reference doesn't take as they are.
  const mask = `app-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={className}
      style={{ color: appColor(app), flex: 'none' }}
    >
      <defs>
        <mask id={mask} maskUnits="userSpaceOnUse" x={0} y={0} width={24} height={24}>
          <g fill="#fff">
            <rect x={3.6} y={3.4} width={16.8} height={19.2} rx={2.8} />
            {/* The clip, with a gap around it where it lies on the board. */}
            <rect x={7.6} y={1.2} width={8.8} height={4.6} rx={1.6} stroke="#000" strokeWidth={1.4} />
          </g>
          <g fill="#000">
            <Inside app={app} />
          </g>
        </mask>
      </defs>
      <rect width={24} height={24} fill="currentColor" mask={`url(#${mask})`} />
    </svg>
  )
}
