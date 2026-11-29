import { useEffect, useState } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { Bold, Italic, Code, List, ListOrdered, Quote, Heading3, Link } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Toggle } from '@/components/ui/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const linkProtocols = ['http:', 'https:', 'mailto:']

const extensions = [
  StarterKit.configure({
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
  Markdown,
]

export function RichTextEditor({
  id,
  value,
  onChange,
  label,
  autoFocus = false,
  placeholder,
  className = '',
}: {
  id: string
  value: string
  onChange: (value: string) => void
  label: string
  autoFocus?: boolean
  placeholder?: string
  className?: string
}) {
  const [linkOpen, setLinkOpen] = useState(false)
  const [url, setUrl] = useState('')

  const editor = useEditor({
    extensions,
    content: value,
    contentType: 'markdown',
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: {
        id,
        role: 'textbox',
        'aria-label': label,
        'aria-multiline': 'true',
        'data-placeholder': placeholder ?? '',
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
          event.preventDefault()
          setUrl(editor?.getAttributes('link').href ?? '')
          setLinkOpen(true)

          return true
        }

        return false
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? '' : editor.getMarkdown()),
  })

  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor?.isActive('bold') ?? false,
      italic: editor?.isActive('italic') ?? false,
      code: editor?.isActive('code') ?? false,
      bulletList: editor?.isActive('bulletList') ?? false,
      orderedList: editor?.isActive('orderedList') ?? false,
      blockquote: editor?.isActive('blockquote') ?? false,
      heading: editor?.isActive('heading', { level: 3 }) ?? false,
    }),
  })

  useEffect(() => {
    if (editor && value !== (editor.isEmpty ? '' : editor.getMarkdown()))
      editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false })
  }, [editor, value])

  if (!editor || !active) return null

  const controls = [
    {
      label: 'Negrita',
      icon: Bold,
      active: active.bold,
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: 'Cursiva',
      icon: Italic,
      active: active.italic,
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: 'Código',
      icon: Code,
      active: active.code,
      run: () => editor.chain().focus().toggleCode().run(),
    },
    {
      label: 'Lista',
      icon: List,
      active: active.bulletList,
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: 'Lista numerada',
      icon: ListOrdered,
      active: active.orderedList,
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      label: 'Cita',
      icon: Quote,
      active: active.blockquote,
      run: () => editor.chain().focus().toggleBlockquote().run(),
    },
    {
      label: 'Título',
      icon: Heading3,
      active: active.heading,
      run: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
    },
  ]

  const applyLink = (): void => {
    const chain = editor.chain().focus().extendMarkRange('link')

    if (url.trim()) chain.setLink({ href: url.trim() }).run()
    else chain.unsetLink().run()

    setLinkOpen(false)
  }

  return (
    <div className={`rich-text-editor ${className}`}>
      <div className="flex flex-wrap gap-0.5 border-b border-border p-1">
        {controls.map(({ label, icon: Icon, active, run }) => (
          <Tooltip key={label}>
            <TooltipTrigger asChild>
              <Toggle
                type="button"
                size="sm"
                className="aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                aria-label={label}
                pressed={active}
                onMouseDown={(event) => event.preventDefault()}
                onPressedChange={run}
              >
                <Icon className="size-3.5" />
              </Toggle>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        ))}
        <Popover
          open={linkOpen}
          onOpenChange={(open) => {
            if (open) setUrl(editor.getAttributes('link').href ?? '')

            setLinkOpen(open)
          }}
        >
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Enlace"
              onMouseDown={(event) => event.preventDefault()}
            >
              <Link className="size-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            aria-label="Editar enlace"
            className="space-y-2"
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            <Label htmlFor={`${id}-url`}>Dirección del enlace</Label>
            <Input
              id={`${id}-url`}
              value={url}
              placeholder="https://…"
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  applyLink()
                }
              }}
            />
            <Button type="button" onClick={applyLink}>
              Aplicar enlace
            </Button>
          </PopoverContent>
        </Popover>
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}

export function RichText({ value, className = '' }: { value: string; className?: string }) {
  const editor = useEditor({
    extensions,
    content: value,
    contentType: 'markdown',
    editable: false,
    editorProps: { attributes: { class: 'rich-text-content' } },
  })

  useEffect(() => {
    editor?.commands.setContent(value, { contentType: 'markdown', emitUpdate: false })
  }, [editor, value])

  return <EditorContent className={className} editor={editor} />
}
