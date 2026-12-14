export function query<T extends Element>(
  selector: string,
  type: new () => T,
  within: ParentNode = document,
): T {
  const element = within.querySelector(selector)

  if (!(element instanceof type)) throw new Error(`Missing element: ${selector}`)

  return element
}

export function clickedButton(event: Event, selector: string): HTMLButtonElement | null {
  if (!(event.target instanceof Element)) return null

  return event.target.closest<HTMLButtonElement>(`button${selector}`)
}

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))
