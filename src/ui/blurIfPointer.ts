import type { MouseEvent } from 'react'

/** After a mouse/touch click, drop focus so a later Space goes to the walkthrough, not this button again. */
export const blurIfPointer = (e: MouseEvent<HTMLElement>) => {
  if (e.detail > 0) e.currentTarget.blur()
}
