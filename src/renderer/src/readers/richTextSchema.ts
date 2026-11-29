import type { marked } from 'marked'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { Paragraph as BaseParagraph } from '@tiptap/extension-paragraph'
import { markdownLexer } from '@shared/markdown'

const linkProtocols = ['http:', 'https:', 'mailto:']

// A line that starts like a block (`# `, `- `, `1. `, `---`, `===`, `|`) would reload as one, so
// the marker gets a backslash, which CommonMark reads as the literal character. Markers that are
// also inline syntax (`*`, `_`, `~`, backtick, `>`) are already escaped or encoded by the codec.
const blockMarker = /^( {0,3})(?:([#+=|-])|(\d{1,9})([.)])(?=[ \t]|$))/gm

export function escapeBlockMarkers(markdown: string): string {
  return markdown.replace(
    blockMarker,
    (_match, space: string, mark?: string, digits?: string, delimiter?: string) =>
      mark ? `${space}\\${mark}` : `${space}${digits}\\${delimiter}`,
  )
}

const Paragraph = BaseParagraph.extend({
  renderMarkdown(node, helpers, context) {
    return escapeBlockMarkers(this.parent?.(node, helpers, context) ?? '')
  },
})

// Tiptap types its `marked` option as the module, but only reads the `Marked` instance API.
export const markdown = Markdown.configure({ marked: markdownLexer as unknown as typeof marked })

// The single schema behind the editor, the read-only view and the Markdown codec.
export const extensions = [
  StarterKit.configure({
    paragraph: false,
    heading: { levels: [3] },
    codeBlock: false,
    horizontalRule: false,
    strike: false,
    underline: false,
    link: {
      openOnClick: false,
      autolink: true,
      defaultProtocol: 'https',
      isAllowedUri: (url, { defaultValidate }) =>
        defaultValidate(url) && URL.canParse(url) && linkProtocols.includes(new URL(url).protocol),
    },
  }),
  Paragraph,
  markdown,
]
