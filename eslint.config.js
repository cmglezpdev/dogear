import js from '@eslint/js'
import ts from 'typescript-eslint'
import hooks from 'eslint-plugin-react-hooks'
import stylistic from '@stylistic/eslint-plugin'

const shadcnElements = {
  button: 'Button, Toggle or ToggleGroup',
  input: 'Input, Checkbox, Switch, RadioGroup or Slider',
  select: 'Select',
  option: 'SelectItem',
  textarea: 'Textarea',
  label: 'Label',
  table: 'Table',
  thead: 'TableHeader',
  tbody: 'TableBody',
  tfoot: 'TableFooter',
  tr: 'TableRow',
  th: 'TableHead',
  td: 'TableCell',
  caption: 'TableCaption',
  dialog: 'Dialog, AlertDialog or Popover',
  progress: 'Progress',
  meter: 'Progress',
  hr: 'Separator',
  details: 'Collapsible or Accordion',
  summary: 'CollapsibleTrigger or AccordionTrigger',
  kbd: 'Kbd',
}

const shadcnRoles = {
  alert: 'Alert',
  alertdialog: 'AlertDialog',
  checkbox: 'Checkbox',
  combobox: 'Select or Combobox',
  dialog: 'Dialog or Popover',
  listbox: 'Select',
  menu: 'DropdownMenu or ContextMenu',
  menuitem: 'DropdownMenuItem',
  option: 'SelectItem',
  progressbar: 'Progress',
  radio: 'RadioGroup or ToggleGroup',
  radiogroup: 'RadioGroup or ToggleGroup',
  slider: 'Slider',
  switch: 'Switch',
  tab: 'Tabs',
  tablist: 'TabsList',
  tabpanel: 'TabsContent',
  tooltip: 'Tooltip',
}

// Matches a class string, whether it is a plain literal, part of a template literal or a cn() argument.
const classText = (pattern) =>
  `:matches(Literal[value=${pattern}], TemplateElement[value.raw=${pattern}])`

const shadcnOnly = [
  ...Object.entries(shadcnElements).map(([element, use]) => ({
    selector: `JSXOpeningElement[name.name='${element}']`,
    message: `Use ${use} from @/components/ui instead of a raw <${element}>. Add a missing one with \`pnpm dlx shadcn@latest add <name>\`.`,
  })),
  ...Object.entries(shadcnRoles).map(([role, use]) => ({
    selector: `JSXAttribute[name.name='role'][value.value='${role}']`,
    message: `role="${role}" builds a widget by hand. Use ${use} from @/components/ui.`,
  })),
  {
    selector: 'JSXAttribute[name.name=/^aria-(pressed|selected|checked)$/]',
    message:
      'Hand-made selection state. Use Toggle, ToggleGroup, Tabs, Checkbox or RadioGroup from @/components/ui.',
  },
  {
    selector: "JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name='title']",
    message: 'Use Tooltip from @/components/ui instead of a title attribute.',
  },
  {
    selector: `JSXOpeningElement[name.name='ToggleGroup']:not(:has(JSXAttribute[name.name='spacing'])) > JSXAttribute[name.name='className'] ${classText(/(^|[\s:])gap-/)}`,
    message:
      'ToggleGroup keeps its items joined (square inner corners, no left border) while spacing is 0. Set spacing={n} instead of a gap-* class.',
  },
  {
    selector: `JSXOpeningElement[name.name='ButtonGroup'] > JSXAttribute[name.name='className'] ${classText(/(^|[\s:])gap-/)}`,
    message:
      'ButtonGroup joins its children and strips their inner corners, so a gap leaves them square. Use a flex div for separate buttons.',
  },
  {
    selector: `JSXAttribute[name.name='className'] ${classText(/#[0-9a-fA-F]{3,8}|rgba?\(/)}`,
    message:
      'Colour literal in className. Add a token to :root in style.css and use its utility (bg-card, text-muted-foreground, ...).',
  },
]

const parentImport = {
  regex: '^\\.\\./',
  message: 'Import through @/ (renderer), @shared/ or @main/ instead of a parent-relative path.',
}

const rendererImport = {
  regex: '^@/',
  message: 'Only the renderer imports @/. Share code through @shared/.',
}

const mainImport = {
  regex: '^@main/',
  message: 'Only main and the tests import @main/. Share code through @shared/.',
}

const restrictImports = (...patterns) => ['error', { patterns: [parentImport, ...patterns] }]
const declaration = ['const', 'let', 'var', 'type', 'interface']

const singleLineDeclaration = [
  'singleline-const',
  'singleline-let',
  'singleline-var',
  'singleline-type',
]

const standalone = ['function', 'class', 'multiline-block-like', 'multiline-expression']

// Later entries win when several match the same pair of statements.
const blankLines = [
  { blankLine: 'always', prev: 'import', next: '*' },
  { blankLine: 'any', prev: 'import', next: 'import' },
  { blankLine: 'always', prev: declaration, next: '*' },
  { blankLine: 'any', prev: singleLineDeclaration, next: singleLineDeclaration },
  { blankLine: 'always', prev: '*', next: standalone },
  { blankLine: 'always', prev: standalone, next: '*' },
  { blankLine: 'always', prev: '*', next: 'export' },
  { blankLine: 'always', prev: 'export', next: '*' },
  { blankLine: 'any', prev: 'singleline-export', next: 'singleline-export' },
  { blankLine: 'always', prev: 'if', next: '*' },
  { blankLine: 'any', prev: 'if', next: 'if' },
  { blankLine: 'always', prev: '*', next: 'return' },
]

export default ts.config(
  {
    ignores: [
      'out/**',
      '**/dist/**',
      '**/.astro/**',
      'node_modules/**',
      'test-results/**',
      '.verify-dogear/**',
      '.dogear-dev/**',
      'playwright-report/**',
      'src/renderer/public/pdfjs/**',
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': hooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'no-restricted-imports': restrictImports(),
    },
  },
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    ignores: ['src/renderer/src/components/ui/**'],
    plugins: { '@stylistic': stylistic },
    rules: {
      '@stylistic/padding-line-between-statements': ['error', ...blankLines],
      '@stylistic/lines-between-class-members': [
        'error',
        'always',
        { exceptAfterSingleLine: true },
      ],
    },
  },
  {
    files: ['src/main/**', 'src/preload/**', 'src/shared/**'],
    rules: { 'no-restricted-imports': restrictImports(rendererImport, mainImport) },
  },
  {
    files: ['src/main/**'],
    rules: { 'no-restricted-imports': restrictImports(rendererImport) },
  },
  {
    files: ['src/renderer/**'],
    rules: { 'no-restricted-imports': restrictImports(mainImport) },
  },
  {
    files: ['src/renderer/src/**/*.tsx'],
    ignores: ['src/renderer/src/components/ui/**'],
    linterOptions: { noInlineConfig: true },
    rules: { 'no-restricted-syntax': ['error', ...shadcnOnly] },
  },
  {
    files: ['scripts/*.mjs', '.agents/skills/*/scripts/*.mjs'],
    languageOptions: {
      globals: { console: 'readonly', process: 'readonly', Buffer: 'readonly', URL: 'readonly' },
    },
  },
)
