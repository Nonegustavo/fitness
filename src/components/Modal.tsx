import { X } from 'lucide-react'
import { useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { tabStops, wrappedStop } from './keys'
import { sheetOnPage, useSheetPull } from './sheetMotion'
import { ToneContext } from './tone'
import { Button, IconButton } from './ui'

/** Open modals, innermost last: Escape only closes the top one. */
const openModals: symbol[] = []
/** The page's own overflow, put back when the last modal closes. */
let pageOverflow = ''

/**
 * The veil behind a sheet: a tap on it closes the sheet. It is also what sees the sheet go: as its cleanup runs,
 * React hasn't taken anything of the sheet off the page yet, so there is still a whole sheet to be seen leaving
 * (sheetMotion.ts).
 */
function Veil({ onClose }: { onClose: () => void }) {
  const veil = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const layer = veil.current?.parentElement
    if (layer) return sheetOnPage(layer)
  }, [])
  return <div ref={veil} className="absolute inset-0 animate-fade bg-black/60 light:bg-black/35" onClick={onClose} />
}

/** Bottom sheet on phones, centered dialog on wider screens. */
export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  // Not an effect dependency: a parent re-rendering mustn't reopen the modal and reshuffle the stack.
  const onEscape = useEffectEvent(() => onClose())
  // Rendered outside the page, so the section color comes from the context, not the DOM.
  const tone = useContext(ToneContext)
  const dialog = useRef<HTMLDivElement>(null)
  const pull = useSheetPull(dialog, onClose)
  useEffect(() => {
    if (!open) return
    const id = Symbol('modal')
    // One lock shared by every open modal. Each saving and restoring its own left the page unscrollable
    // when a nested modal's saved "hidden" was put back last.
    if (openModals.length === 0) {
      pageOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    openModals.push(id)
    // The focus comes into the sheet, so the keyboard and a screen reader start there instead of on the
    // page behind. Onto the sheet itself, not a field (that would bring up the phone's keyboard), unless
    // one already asked for it (autoFocus).
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (dialog.current && !dialog.current.contains(document.activeElement)) dialog.current.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (openModals.at(-1) !== id) return
      if (event.key === 'Escape') onEscape()
      else if (event.key === 'Tab' && dialog.current) {
        // Tab goes around inside the sheet, never out to the page under it.
        const inside = dialog.current.contains(document.activeElement) && document.activeElement !== dialog.current
        const to = wrappedStop(tabStops(dialog.current), inside ? (document.activeElement as HTMLElement) : null, event.shiftKey)
        if (!to) return
        event.preventDefault()
        to.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      openModals.splice(openModals.indexOf(id), 1)
      document.removeEventListener('keydown', onKey)
      if (openModals.length === 0) document.body.style.overflow = pageOverflow
      // And back to what opened it, when that is still on the page.
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <Veil onClose={onClose} />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-tone={tone}
        className="relative flex max-h-[92dvh] w-full animate-sheet flex-col rounded-t-2xl border border-line bg-surface outline-none sm:max-w-md sm:rounded-2xl"
      >
        <header {...pull} className="relative flex items-center justify-between gap-2 px-5 pt-4 pb-2 max-sm:touch-none max-sm:select-none">
          {/* On a phone the sheet closes when pulled down by its top: the handle says so. */}
          <span aria-hidden className="absolute top-1.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-baseline sm:hidden" />
          <h2 className="num text-[22px] leading-tight">{title}</h2>
          <IconButton label="Fechar" onClick={onClose}>
            <X size={20} />
          </IconButton>
        </header>
        {/* --panel-bottom: in the side panel (src/panel), what the phone's bar or the keyboard takes. */}
        <div className="scroll-fade-y overflow-y-auto px-5 pb-[max(env(safe-area-inset-bottom),var(--panel-bottom,0px),1.25rem)]">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function Confirm({
  title,
  message,
  confirmLabel,
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string
  message: ReactNode
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal open title={title} onClose={onClose}>
      <div className="text-sm text-ink-2">{message}</div>
      <div className="mt-5 flex gap-2">
        <Button className="flex-1" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          className="flex-1"
          onClick={() => {
            onConfirm()
            onClose()
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  )
}
