import { useEffect, useRef, useState } from 'react'
import { AppIcon, appName, appShortName, type FamilyApp } from './AppIcon'
import { cx } from './ui'

/** Where each app of the family lives: the switcher opens it in this same tab. */
const SITES: Record<FamilyApp, string> = {
  task: 'https://nonegustavo.github.io/nonetask/',
  cash: 'https://nonegustavo.github.io/nonecash/',
  fit: 'https://nonegustavo.github.io/fitness/',
}

const ORDER: FamilyApp[] = ['task', 'cash', 'fit']

/**
 * The app's clipboard at the top of the computer's menu. With the mouse on it (or focus, or a click),
 * the screen darkens and the other apps of the family open to its side, each with its short name;
 * a click on one opens it here, in the same tab.
 */
export function AppSwitcher({ app }: { app: FamilyApp }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const others = ORDER.filter((a) => a !== app)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      {/* The dark veil over the page (the menu sits above the page, so the veil covers it all), under the switcher; a click on it closes. */}
      <div
        aria-hidden
        onClick={() => setOpen(false)}
        className={cx(
          'fixed inset-0 z-10 bg-black/55 transition-opacity duration-200',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      <div
        ref={box}
        className="relative z-20 flex"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onBlur={(event) => {
          if (!box.current?.contains(event.relatedTarget as Node | null)) setOpen(false)
        }}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${appName(app)}: trocar de app`}
          onClick={() => setOpen((v) => !v)}
          onFocus={() => setOpen(true)}
          className="flex flex-col items-center gap-1 rounded-lg"
        >
          <AppIcon app={app} size={40} />
          <span className={cx('text-[11px] font-semibold text-white transition-opacity duration-200', open ? 'opacity-100' : 'opacity-0')}>
            {appShortName(app)}
          </span>
        </button>
        {/* The other apps, sliding out to the side; the padding keeps the mouse inside on the way. */}
        <ul aria-label="Outros apps" className={cx('absolute top-0 left-full flex gap-3 pl-4', !open && 'pointer-events-none')}>
          {others.map((other, i) => (
            <li
              key={other}
              style={{ transitionDelay: open ? `${i * 40}ms` : '0ms' }}
              className={cx('transition duration-200 ease-out', open ? 'translate-x-0 opacity-100' : '-translate-x-3 opacity-0')}
            >
              <a
                href={SITES[other]}
                tabIndex={open ? 0 : -1}
                aria-label={`Abrir o ${appName(other)}`}
                className="flex flex-col items-center gap-1 rounded-lg transition hover:scale-110 focus-visible:scale-110"
              >
                <AppIcon app={other} size={40} />
                <span className="text-[11px] font-semibold text-white">{appShortName(other)}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}
