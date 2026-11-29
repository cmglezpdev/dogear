import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { Bold, Italic, Code, List, ListOrdered, Quote, Heading3, Link } from 'lucide-react'
import { maxAnnotationBody } from '@shared/contracts'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Toggle } from '@/components/ui/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { extensions } from './richTextSchema'

export const bodyTooLong = (body: string): boolean => body.length > maxAnnotationBody

// A scheme-less address such as `example.com` is read as https.
const withScheme = (address: string): string =>
  /^[a-z][a-z\d+.-]*:/i.test(address) ? address : `https://${address}`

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
  const [linkInvalid, setLinkInvalid] = useState(false)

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
          setLinkInvalid(false)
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
    const address = url.trim()
    const href = withScheme(address)

    // Check first: a chain moves the focus to the editor, and closes the popover, even when it fails.
    if (address && !editor.can().setLink({ href })) {
      setLinkInvalid(true)

      return
    }

    const chain = editor.chain().focus().extendMarkRange('link')

    if (address) chain.setLink({ href }).run()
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

            setLinkInvalid(false)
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
              aria-invalid={linkInvalid}
              aria-describedby={linkInvalid ? `${id}-url-error` : undefined}
              onChange={(event) => {
                setUrl(event.target.value)
                setLinkInvalid(false)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  applyLink()
                }
              }}
            />
            {linkInvalid && (
              <Alert variant="destructive" id={`${id}-url-error`} className="px-3 py-2 text-xs">
                <AlertDescription>Usa una dirección http, https o mailto.</AlertDescription>
              </Alert>
            )}
            <Button type="button" onClick={applyLink}>
              Aplicar enlace
            </Button>
          </PopoverContent>
        </Popover>
      </div>
      <EditorContent editor={editor} />
      {bodyTooLong(value) && (
        <Alert variant="destructive" className="px-3 py-2 text-xs">
          <AlertDescription>El comentario es demasiado largo.</AlertDescription>
        </Alert>
      )}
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

  // The editor starts with `value`, so only a later change needs parsing again.
  const applied = useRef(value)

  useEffect(() => {
    if (!editor || applied.current === value) return

    applied.current = value
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false })
  }, [editor, value])

  return <EditorContent className={className} editor={editor} />
}
