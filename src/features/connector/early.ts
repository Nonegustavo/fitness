/**
 * Imported right after ota/early in main.tsx, before the router reads the address. When Claude asks
 * for access, Supabase Auth opens the site with `?authorization_id=…`; the screen that answers is in
 * the hash (see connector.ts).
 */
import { consentAddress } from './connector'

const address = consentAddress(location)
if (address !== undefined) {
  try {
    history.replaceState(null, '', address)
  } catch {
    // The app opens on its first screen instead.
  }
}
