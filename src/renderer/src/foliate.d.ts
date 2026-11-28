declare module 'foliate-js/view.js' {
  export interface TocItem {
    label: string
    href: string
    subitems?: TocItem[]
  }
  export class View extends HTMLElement {
    book: { toc?: TocItem[]; destroy?: () => void }
    renderer: HTMLElement & { setStyles(css: string): void }
    lastLocation: { cfi: string; fraction: number } | null
    open(url: string): Promise<void>
    init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>
    goTo(target: string | number): Promise<void>
    prev(): Promise<void>
    next(): Promise<void>
    close(): void
  }
}
