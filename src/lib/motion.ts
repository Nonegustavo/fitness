import { scrollScreen } from './scroll'

/** Whether the device asks for less motion: what would slide or fade is then just put where it ends. */
export const reducedMotion = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Back to the top of the screen, gliding there unless the device asks for less motion. */
export function scrollToTop(): void {
  scrollScreen(0, reducedMotion() ? 'auto' : 'smooth')
}
