// A stand-in for the four React hooks that `useReadingTimer` uses, for one mounted component.
// It keeps React's rules that matter here: state survives renders, a state change renders again,
// an effect runs after the render when its dependencies changed, and its cleanup runs first and
// on unmount. Renders are flushed by the caller, after each user action and each timer callback.

type Cleanup = void | (() => void)

interface EffectSlot {
  deps: readonly unknown[] | undefined
  cleanup: Cleanup
}

let slots: unknown[] = []
let cursor = 0
let dirty = false
let queued: (() => void)[] = []
let component: (() => unknown) | null = null
let output: unknown

const changed = (before: readonly unknown[] | undefined, after: readonly unknown[] | undefined) =>
  !before ||
  !after ||
  before.length !== after.length ||
  before.some((item, i) => !Object.is(item, after[i]))

function slot<T>(create: () => T): T {
  if (cursor === slots.length) slots.push(create())

  return slots[cursor++] as T
}

export function useState<T>(initial: T | (() => T)): [T, (next: T) => void] {
  const cell = slot(() => ({
    value: typeof initial === 'function' ? (initial as () => T)() : initial,
  }))

  const set = (next: T): void => {
    if (Object.is(cell.value, next)) return

    cell.value = next
    dirty = true
  }

  return [cell.value, set]
}

export function useRef<T>(initial: T): { current: T } {
  return slot(() => ({ current: initial }))
}

export function useCallback<T>(callback: T, deps: readonly unknown[]): T {
  const cell = slot(() => ({ callback, deps }))

  if (changed(cell.deps, deps)) Object.assign(cell, { callback, deps })

  return cell.callback
}

export function useEffect(effect: () => Cleanup, deps?: readonly unknown[]): void {
  const cell = slot<EffectSlot>(() => ({ deps: undefined, cleanup: undefined }))

  if (!changed(cell.deps, deps)) return

  cell.deps = deps

  queued.push(() => {
    if (typeof cell.cleanup === 'function') cell.cleanup()

    cell.cleanup = effect()
  })
}

function render(): void {
  if (!component) return

  cursor = 0
  dirty = false
  output = component()

  const effects = queued

  queued = []
  for (const run of effects) run()
}

// Renders again until no state change is waiting, as React does after an event or a timer.
export function flush(): void {
  while (dirty && component) render()
}

// Captures the mounted component so a search can try one action and come back. Hook cells keep
// their identity, because the hook's own closures hold them. Only their contents are restored.
export function snapshot(): () => void {
  const cells = [...slots]
  const contents = cells.map((cell) => ({ ...(cell as object) }))
  const saved = { component, output, dirty, queued: [...queued] }

  return () => {
    cells.forEach((cell, index) => Object.assign(cell as object, contents[index]))
    slots = [...cells]
    component = saved.component
    output = saved.output
    dirty = saved.dirty
    queued = [...saved.queued]
  }
}

export function mount<T>(body: () => T): { result: () => T; unmount: () => void } {
  slots = []
  queued = []
  component = body
  render()
  flush()

  return {
    result: () => output as T,
    unmount: () => {
      component = null

      for (const cell of slots) {
        const cleanup = (cell as Partial<EffectSlot> | null)?.cleanup

        if (typeof cleanup === 'function') cleanup()
      }

      slots = []
    },
  }
}
