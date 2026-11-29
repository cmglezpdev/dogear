import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const eslint = new ESLint()

async function violations(
  code: string,
  filePath = 'src/renderer/src/Example.tsx',
): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath })

  return result.messages
    .filter((message) => message.ruleId === 'no-restricted-syntax')
    .map((message) => message.message)
}

describe('renderer controls come from shadcn', () => {
  it.each([
    ['<button onClick={() => undefined}>Abrir</button>', 'Button'],
    ['<select><option>Uno</option></select>', 'Select'],
    ['<textarea />', 'Textarea'],
    ['<input type="number" />', 'Input'],
    ['<table><tbody><tr><td>1</td></tr></tbody></table>', 'Table'],
    ['<div role="dialog">Hola</div>', 'Dialog'],
    ['<div role="tablist" />', 'TabsList'],
    ['<span aria-pressed>Lápiz</span>', 'ToggleGroup'],
    ['<span title="Ayuda">?</span>', 'Tooltip'],
  ])('rejects %s', async (jsx, replacement) => {
    const messages = await violations(`export const Example = () => ${jsx}\n`)

    expect(messages.join('\n')).toContain(replacement)
  })

  it('cannot be switched off with an inline comment', async () => {
    const messages = await violations(
      '// eslint-disable-next-line no-restricted-syntax\nexport const Example = () => <button>Abrir</button>\n',
    )

    expect(messages).not.toHaveLength(0)
  })

  it('accepts shadcn components', async () => {
    const code = `import { Button } from '@/components/ui/button'
export const Example = () => <Button aria-label="Abrir">Abrir</Button>
`

    expect(await violations(code)).toEqual([])
  })

  it('lets components/ui wrap the raw elements', async () => {
    const code = 'export const Button = () => <button aria-pressed title="x" />\n'

    expect(await violations(code, 'src/renderer/src/components/ui/button.tsx')).toEqual([])
  })
})
