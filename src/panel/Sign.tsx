import type { SignShape } from './tasks'

/**
 * A bullet's sign drawn as NoneTask draws it (src/features/journal/Sign.tsx there): one square of the dot
 * grid, with the dot, the ×, the arrows, the hollow dot or the dash.
 */
export function Sign({ shape }: { shape: SignShape }) {
  return (
    <svg
      viewBox="0 0 28 28"
      aria-hidden
      className="bj-cell block"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {(shape === 'task' || shape === 'cancelled') && <circle cx={14} cy={14} r={3.2} fill="currentColor" stroke="none" />}
      {shape === 'done' && <path d="M9.5 9.5 18.5 18.5M18.5 9.5 9.5 18.5" />}
      {shape === 'migrated' && <path d="M11 8.5 17 14l-6 5.5" />}
      {shape === 'scheduled' && <path d="M17 8.5 11 14l6 5.5" />}
      {/* An event: the task's dot, the same size, hollow; done, the done task's × over it. */}
      {(shape === 'event' || shape === 'done-event') && <circle cx={14} cy={14} r={2.75} strokeWidth={1.4} />}
      {shape === 'done-event' && <path d="M9.5 9.5 18.5 18.5M18.5 9.5 9.5 18.5" />}
      {shape === 'note' && <path d="M9 14h10" />}
    </svg>
  )
}
