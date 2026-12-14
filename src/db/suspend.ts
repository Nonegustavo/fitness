import type Dexie from 'dexie'

/**
 * Lets go of the database while the page is suspended, so that it never holds back another page.
 *
 * The WebView suspends a page one minute after it leaves the screen (the document's `freeze` event), and what
 * the page has asked of the database then never gets its answer. The Android app has two pages over the same
 * database, the app's and the side panel's (src/panel), and a transaction left open in one of them, even one
 * that only reads, keeps every later write to the same tables waiting in the other: the app stopped answering
 * the taps until it was restarted. A suspended page also went on hearing about the changes made in the other,
 * and each one had it start another such read.
 *
 * So, as it's suspended, the page undoes what was still running (whoever asked for it gets an error) and
 * closes its connection. What it asks for from then on waits to open the database again, which holds nobody
 * back. When it goes on, it reads everything again.
 */
export function releaseWhenSuspended(db: Dexie): void {
  if (typeof document === 'undefined') return

  const running = new Set<IDBTransaction>()
  db.use({
    stack: 'dbcore',
    name: 'running transactions',
    create: (core) => ({
      transaction(stores, mode, options) {
        const started = core.transaction(stores, mode, options)
        const transaction = started as unknown as IDBTransaction
        const ended = () => running.delete(transaction)
        running.add(transaction)
        transaction.addEventListener('complete', ended)
        transaction.addEventListener('abort', ended)
        return started
      },
    }),
  })

  let released = false
  document.addEventListener('freeze', () => {
    released = true
    for (const transaction of running) {
      try {
        transaction.abort()
      } catch {
        // Finished already, with its event still to come.
      }
    }
    running.clear()
    dispatchEvent(putAside('pagehide'))
  })

  // `resume` comes first when the page goes on. Capacitor has an event with the same name for the app coming
  // back, which may be sent before that: no harm done, as reading still waits for the page to go on.
  const goOn = () => {
    if (!released) return
    released = false
    dispatchEvent(putAside('pageshow'))
  }
  document.addEventListener('resume', goOn)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') goOn()
  })
}

/**
 * What the browser tells a page it keeps aside and brings back (the back/forward cache). Dexie already knows
 * what to do then: it closes the connection and stops hearing about other pages' changes; back, it listens
 * again and runs the live queries anew.
 */
const putAside = (type: 'pagehide' | 'pageshow'): Event => Object.assign(new Event(type), { persisted: true })
