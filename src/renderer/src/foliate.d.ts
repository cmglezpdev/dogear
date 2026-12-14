declare module 'foliate-js/overlayer.js' {
  export type Draw = (
    rects: { left: number; top: number; width: number; height: number }[],
    options?: { color?: string },
  ) => SVGElement

  export class Overlayer {
    static highlight: Draw
    static outline: Draw
  }
}
declare module 'foliate-js/epubcfi.js' {
  export function compare(a: string, b: string): number
  export function collapse(cfi: string): string

  export interface Part {
    index: number
    id?: string | null
    offset?: number
  }

  // One list of steps per document: the package, then the chapter.
  export type Path = Part[][]
  export type ParsedCFI = Path | { parent: Path; start: Path; end: Path }
  export function parse(cfi: string): ParsedCFI

  export function toElement<Node>(
    doc: { documentElement: Node },
    parts: Part[],
  ): Node | null | undefined

  // `createRange` returns only what the function calls on it, so any DOM can resolve a CFI.
  export interface RangeSink<Node> {
    setStart(node: Node, offset?: number): void
    setEnd(node: Node, offset?: number): void
    setStartBefore(node: Node): void
    setStartAfter(node: Node): void
    setEndBefore(node: Node): void
    setEndAfter(node: Node): void
  }

  export function toRange<Node>(
    doc: { documentElement: Node; createRange(): RangeSink<Node> },
    parts: ParsedCFI,
  ): unknown
}
declare module 'foliate-js/view.js' {
  export function makeBook(url: string): Promise<{
    getCover(): Promise<Blob | null>
    destroy?: () => void
  }>

  export interface TocItem {
    label: string
    href: string
    subitems?: TocItem[]
  }

  export class View extends HTMLElement {
    book: { toc?: TocItem[]; destroy?: () => void }
    renderer: HTMLElement & {
      setStyles(css: string): void
      getContents(): { doc: Document; index: number }[]
    }

    lastLocation: { cfi: string; fraction: number } | null
    open(url: string): Promise<void>
    init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>
    goTo(target: string | number): Promise<void>
    prev(): Promise<void>
    next(): Promise<void>
    getCFI(index: number, range?: Range): string
    addAnnotation(annotation: {
      value: string
      color?: string
      id?: string
      note?: boolean
    }): Promise<{ index: number; label: string } | undefined>
    deleteAnnotation(annotation: { value: string }): Promise<unknown>
    resolveNavigation(value: string): Promise<{ index: number; anchor: (doc: Document) => Range }>
    close(): void
  }
}
